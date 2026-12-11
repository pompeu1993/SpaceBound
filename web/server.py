#!/usr/bin/env python3
"""
Servidor HTTP standalone para SpaceBound Online (WebAssembly + WebGL2).
100% independente da Steam ou de qualquer servico externo.
Inclui cabecalhos COOP/COEP obrigatorios para SharedArrayBuffer (pthreads Wasm)
e banco de dados local SQLite (starbound_local.db) para contas, personagens e universo.
"""

import argparse
import base64
import hashlib
import http.server
import json
import os
import shutil
import socket
import socketserver
import sqlite3
import ssl
import struct
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http import cookies as http_cookies
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
DIST_DIR = ROOT_DIR.parent / "OpenStarbound" / "dist"
LOCAL_PAK_PATH = ROOT_DIR / "packed.pak"
LOCAL_DB_PATH = ROOT_DIR / "starbound_local.db"
CERT_DIR = ROOT_DIR / ".cert"
DB_LOCK = threading.Lock()
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
BRIDGE_HOST = "127.0.0.1"
BRIDGE_PORT = 21026
STATUS_PORT = 21027
BATTLE_PORT = 21028


def load_dotenv_file():
    env_map = {}
    for candidate in (ROOT_DIR.parent / ".env", ROOT_DIR / ".env"):
        if not candidate.is_file():
            continue
        try:
            for raw in candidate.read_text(encoding="utf-8", errors="ignore").splitlines():
                line = raw.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k:
                    env_map[k] = v
        except Exception:
            pass
    return env_map


DOTENV_VALUES = load_dotenv_file()


def get_env(key, default=""):
    return os.environ.get(key) or DOTENV_VALUES.get(key) or default


def _recv_exact(sock, n):
    chunks = bytearray()
    while len(chunks) < n:
        data = sock.recv(n - len(chunks))
        if not data:
            return None
        chunks.extend(data)
    return bytes(chunks)


def _ws_send_frame(sock, opcode, payload):
    length = len(payload)
    header = bytearray([0x80 | (opcode & 0x0F)])
    if length < 126:
        header.append(length)
    elif length < 65536:
        header.append(126)
        header.extend(struct.pack("!H", length))
    else:
        header.append(127)
        header.extend(struct.pack("!Q", length))
    sock.sendall(bytes(header) + payload)


def _ws_read_message(sock):
    """Reads a complete (possibly fragmented) RFC 6455 WebSocket message."""
    fragments = None
    msg_opcode = None
    while True:
        hdr = _recv_exact(sock, 2)
        if hdr is None:
            return None, None
        b1, b2 = hdr[0], hdr[1]
        fin = (b1 & 0x80) != 0
        opcode = b1 & 0x0F
        masked = (b2 & 0x80) != 0
        length = b2 & 0x7F
        if length == 126:
            ext = _recv_exact(sock, 2)
            if ext is None:
                return None, None
            length = struct.unpack("!H", ext)[0]
        elif length == 127:
            ext = _recv_exact(sock, 8)
            if ext is None:
                return None, None
            length = struct.unpack("!Q", ext)[0]
        if length > 64 * 1024 * 1024:
            return None, None
        mask_key = _recv_exact(sock, 4) if masked else None
        if masked and mask_key is None:
            return None, None
        payload = _recv_exact(sock, length) if length > 0 else b""
        if payload is None:
            return None, None
        if masked and length > 0:
            # Fast XOR unmasking using int chunks
            ba = bytearray(payload)
            m0, m1, m2, m3 = mask_key[0], mask_key[1], mask_key[2], mask_key[3]
            for i in range(0, length - 3, 4):
                ba[i] ^= m0
                ba[i + 1] ^= m1
                ba[i + 2] ^= m2
                ba[i + 3] ^= m3
            for i in range(length - (length % 4), length):
                ba[i] ^= mask_key[i & 3]
            payload = bytes(ba)

        if opcode == 0x8:  # Close
            return 0x8, payload
        if opcode == 0x9:  # Ping
            return 0x9, payload
        if opcode == 0xA:  # Pong
            continue

        if opcode != 0x0:
            msg_opcode = opcode
            if fin:
                return msg_opcode, payload
            fragments = bytearray(payload)
        else:
            if fragments is None:
                return None, None
            fragments.extend(payload)
            if fin:
                return msg_opcode, bytes(fragments)


def get_local_lan_ips():
    ips = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(("8.8.8.8", 80))
            ip = s.getsockname()[0]
            if ip and not ip.startswith("127."):
                ips.append(ip)
        finally:
            s.close()
    except Exception:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if ip and not ip.startswith("127.") and ip not in ips:
                ips.append(ip)
    except Exception:
        pass
    return ips


def find_openssl_binary():
    found = shutil.which("openssl")
    if found:
        return found
    for candidate in (
        r"C:\Program Files\Git\usr\bin\openssl.exe",
        r"C:\Program Files\Git\mingw64\bin\openssl.exe",
    ):
        if Path(candidate).is_file():
            return candidate
    return None


def ensure_self_signed_cert(lan_ips):
    CERT_DIR.mkdir(parents=True, exist_ok=True)
    cert_path = CERT_DIR / "cert.pem"
    key_path = CERT_DIR / "key.pem"
    if cert_path.is_file() and key_path.is_file():
        return cert_path, key_path

    openssl = find_openssl_binary()
    if not openssl:
        raise RuntimeError(
            "OpenSSL nao encontrado para gerar certificado HTTPS local. Instale OpenSSL ou use tunel HTTPS (cloudflared/ngrok)."
        )

    san_entries = ["DNS:localhost", "IP:127.0.0.1"]
    for ip in lan_ips:
        san_entries.append(f"IP:{ip}")
    san = ",".join(san_entries)

    cmd = [
        openssl, "req", "-x509", "-newkey", "rsa:2048",
        "-keyout", str(key_path), "-out", str(cert_path),
        "-sha256", "-days", "365", "-nodes",
        "-subj", "/CN=SpaceBound Online Local",
        "-addext", f"subjectAltName={san}",
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    return cert_path, key_path


def init_local_db():
    with DB_LOCK:
        conn = sqlite3.connect(str(LOCAL_DB_PATH))
        try:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS storage_files (
                    path TEXT PRIMARY KEY,
                    content_b64 TEXT NOT NULL,
                    updated_at REAL NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS accounts (
                    email TEXT PRIMARY KEY,
                    password_hash TEXT NOT NULL,
                    storage_dir TEXT NOT NULL,
                    updated_at REAL NOT NULL
                )
                """
            )
            conn.commit()
        finally:
            conn.close()


class StarboundWebHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT_DIR), **kwargs)

    def end_headers(self):
        # Obrigatorio para SharedArrayBuffer / Emscripten pthreads + WASMFS (Desktop & Mobile)
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Access-Control-Allow-Origin", "*")
        path_lower = (getattr(self, "path", "") or "").lower()
        clean_path = path_lower.split("?", 1)[0]
        is_versioned_binary = (
            ("?v=" in path_lower or "&v=" in path_lower)
            and clean_path.endswith((".wasm", ".data", ".js", ".css", ".png"))
        ) or clean_path.endswith((".mp3", ".svg"))
        if is_versioned_binary and not clean_path.startswith("/api/"):
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        else:
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        super().end_headers()

    def guess_type(self, path):
        p = str(path).lower()
        if p.endswith(".wasm"):
            return "application/wasm"
        if p.endswith(".js"):
            return "application/javascript"
        if p.endswith(".css"):
            return "text/css; charset=utf-8"
        if p.endswith(".svg"):
            return "image/svg+xml"
        if p.endswith(".json") or p.endswith(".webmanifest"):
            return "application/manifest+json; charset=utf-8"
        if p.endswith(".mp3"):
            return "audio/mpeg"
        if p.endswith(".ogg"):
            return "audio/ogg"
        if p.endswith(".data") or p.endswith(".pak"):
            return "application/octet-stream"
        return super().guess_type(path)

    def _send_json(self, code, obj, extra_cookies=None):
        payload = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        if extra_cookies:
            for c in extra_cookies:
                self.send_header("Set-Cookie", c)
        self.end_headers()
        self.wfile.write(payload)

    def _read_json_body(self):
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length).decode("utf-8", errors="replace") if length > 0 else "{}"
        try:
            return json.loads(raw)
        except Exception:
            return {}

    def _parse_req_cookies(self):
        jar = http_cookies.SimpleCookie()
        raw = self.headers.get("Cookie", "")
        if raw:
            try:
                jar.load(raw)
            except Exception:
                pass
        return {k: urllib.parse.unquote(m.value) for k, m in jar.items()}

    def _make_auth_cookies(self, access_tok, refresh_tok="", clear=False):
        max_a = 0 if clear else 3600
        max_r = 0 if clear else 60 * 60 * 24 * 30
        out = [f"sb_access_token={urllib.parse.quote(access_tok or '')}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_a}"]
        if refresh_tok or clear:
            out.append(f"sb_refresh_token={urllib.parse.quote(refresh_tok or '')}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_r}")
        return out

    def _supabase_auth_req(self, endpoint, method="GET", body=None, user_token=""):
        supa_url = get_env("SUPABASE_URL", "").rstrip("/")
        supa_pub = get_env("SUPABASE_PUBLISHABLE_KEY") or get_env("SUPABASE_ANON_KEY", "")
        if not supa_url or not supa_pub:
            return None
        headers = {"apikey": supa_pub, "Accept": "application/json"}
        if user_token:
            headers["Authorization"] = f"Bearer {user_token}"
        elif supa_pub.startswith("eyJ"):
            headers["Authorization"] = f"Bearer {supa_pub}"
        data_bytes = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data_bytes = json.dumps(body).encode("utf-8")
        req = urllib.request.Request(f"{supa_url}/auth/v1/{endpoint.lstrip('/')}", data=data_bytes, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                txt = resp.read().decode("utf-8", errors="replace")
                return resp.status, (json.loads(txt) if txt else {})
        except urllib.error.HTTPError as e:
            txt = e.read().decode("utf-8", errors="replace")
            try:
                parsed = json.loads(txt)
            except Exception:
                parsed = {"message": txt}
            return e.code, parsed
        except Exception:
            return None

    def do_POST(self):
        parsed_path = self.path.split("?", 1)[0]

        if parsed_path == "/api/auth/login":
            body = self._read_json_body()
            email = str(body.get("email", "")).strip().lower()
            password = str(body.get("password", ""))
            if not email or not password:
                self._send_json(400, {"ok": False, "error": "Informe e-mail e senha."})
                return
            supa = self._supabase_auth_req("token?grant_type=password", method="POST", body={"email": email, "password": password})
            if supa is not None:
                code, data = supa
                if code == 200 and data.get("access_token"):
                    user_obj = data.get("user") or {}
                    app_meta = user_obj.get("app_metadata") or {}
                    pub_user = {"id": user_obj.get("id", ""), "email": user_obj.get("email", email), "isAdmin": app_meta.get("role") == "admin"}
                    self._send_json(200, {"ok": True, "authenticated": True, "user": pub_user}, self._make_auth_cookies(data["access_token"], data.get("refresh_token", "")))
                    return
                raw_err = str(data.get("msg") or data.get("error_description") or data.get("message") or "")
                friendly = "E-mail ou senha incorretos." if "invalid login" in raw_err.lower() else (raw_err or "Falha no login.")
                self._send_json(401, {"ok": False, "error": friendly})
                return
            # Fallback offline SQLite
            pw_hash = hashlib.sha256(password.encode("utf-8")).hexdigest()
            with DB_LOCK:
                conn = sqlite3.connect(str(LOCAL_DB_PATH))
                try:
                    row = conn.execute("SELECT password_hash FROM accounts WHERE email = ?", (email,)).fetchone()
                finally:
                    conn.close()
            if not row or row[0] != pw_hash:
                self._send_json(401, {"ok": False, "error": "E-mail ou senha incorretos."})
                return
            tok = f"local:{email}"
            self._send_json(200, {"ok": True, "authenticated": True, "user": {"id": email, "email": email, "isAdmin": email == "admin@teste.com"}}, self._make_auth_cookies(tok))
            return

        if parsed_path == "/api/auth/signup":
            body = self._read_json_body()
            email = str(body.get("email", "")).strip().lower()
            password = str(body.get("password", ""))
            if not email or "@" not in email or len(password) < 6:
                self._send_json(400, {"ok": False, "error": "Informe e-mail válido e senha com pelo menos 6 caracteres."})
                return
            supa = self._supabase_auth_req("signup", method="POST", body={"email": email, "password": password})
            if supa is not None:
                code, data = supa
                if code in (200, 201):
                    if data.get("access_token"):
                        user_obj = data.get("user") or {}
                        pub_user = {"id": user_obj.get("id", ""), "email": user_obj.get("email", email), "isAdmin": False}
                        self._send_json(200, {"ok": True, "authenticated": True, "emailConfirmationRequired": False, "user": pub_user}, self._make_auth_cookies(data["access_token"], data.get("refresh_token", "")))
                        return
                    self._send_json(200, {"ok": True, "authenticated": False, "emailConfirmationRequired": True, "message": "Conta criada! Verifique seu e-mail para confirmar antes de entrar."})
                    return
                self._send_json(400, {"ok": False, "error": str(data.get("msg") or data.get("message") or "Não foi possível cadastrar.")})
                return
            # Fallback offline SQLite
            pw_hash = hashlib.sha256(password.encode("utf-8")).hexdigest()
            storage_dir = "player_" + hashlib.sha256(email.encode("utf-8")).hexdigest()[:12]
            with DB_LOCK:
                conn = sqlite3.connect(str(LOCAL_DB_PATH))
                try:
                    conn.execute("INSERT OR REPLACE INTO accounts (email, password_hash, storage_dir, updated_at) VALUES (?, ?, ?, ?)", (email, pw_hash, storage_dir, time.time()))
                    conn.commit()
                finally:
                    conn.close()
            self._send_json(200, {"ok": True, "authenticated": True, "emailConfirmationRequired": False, "user": {"id": email, "email": email, "isAdmin": email == "admin@teste.com"}}, self._make_auth_cookies(f"local:{email}"))
            return

        if parsed_path == "/api/auth/recover":
            body = self._read_json_body()
            email = str(body.get("email", "")).strip().lower()
            supa = self._supabase_auth_req("recover", method="POST", body={"email": email})
            if supa is not None and supa[0] not in (200, 204):
                self._send_json(400, {"ok": False, "error": str(supa[1].get("msg") or "Não foi possível enviar recuperação.")})
                return
            self._send_json(200, {"ok": True, "message": "Se este e-mail estiver cadastrado, enviamos um link de redefinição de senha."})
            return

        if parsed_path == "/api/auth/logout":
            cks = self._parse_req_cookies()
            tok = cks.get("sb_access_token", "")
            if tok and not tok.startswith("local:"):
                self._supabase_auth_req("logout", method="POST", user_token=tok)
            self._send_json(200, {"ok": True, "authenticated": False}, self._make_auth_cookies("", "", clear=True))
            return

        if parsed_path == "/api/client-log":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length).decode("utf-8", errors="replace")
            try:
                data = json.loads(raw)
                for line in data.get("lines", []):
                    print(f"[BROWSER] {line}", flush=True)
            except Exception:
                print(f"[BROWSER-RAW] {raw}", flush=True)
            self.send_response(204)
            self.end_headers()
            return

        if parsed_path == "/api/db/sync":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length).decode("utf-8", errors="replace")
            try:
                data = json.loads(raw)
                files = data.get("files", {})
                now = time.time()
                with DB_LOCK:
                    conn = sqlite3.connect(str(LOCAL_DB_PATH))
                    try:
                        for fpath, b64 in files.items():
                            conn.execute(
                                "INSERT OR REPLACE INTO storage_files (path, content_b64, updated_at) VALUES (?, ?, ?)",
                                (fpath, b64, now),
                            )
                            if fpath == "/storage/accounts_db.json":
                                try:
                                    acc_json = json.loads(base64.b64decode(b64).decode("utf-8"))
                                    for email, info in acc_json.get("accounts", {}).items():
                                        conn.execute(
                                            "INSERT OR REPLACE INTO accounts (email, password_hash, storage_dir, updated_at) VALUES (?, ?, ?, ?)",
                                            (
                                                email,
                                                info.get("passwordHash", ""),
                                                info.get("storageDir", "player"),
                                                now,
                                            ),
                                        )
                                except Exception:
                                    pass
                        conn.commit()
                    finally:
                        conn.close()
                payload = json.dumps({"ok": True, "synced": len(files)}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
            except Exception as e:
                payload = json.dumps({"ok": False, "error": str(e)}).encode("utf-8")
                self.send_response(500)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
            return

        if parsed_path == "/api/db/reset":
            with DB_LOCK:
                conn = sqlite3.connect(str(LOCAL_DB_PATH))
                try:
                    conn.execute("DELETE FROM storage_files")
                    conn.execute("DELETE FROM accounts")
                    conn.commit()
                finally:
                    conn.close()
            payload = json.dumps({"ok": True}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        self.send_error(404)

    def _handle_websocket_proxy(self, target_port=BRIDGE_PORT, ws_opcode=0x2):
        ws_key = self.headers.get("Sec-WebSocket-Key")
        if not ws_key:
            self.send_error(400, "Missing Sec-WebSocket-Key")
            return

        try:
            bridge = socket.create_connection((BRIDGE_HOST, target_port), timeout=5.0)
            bridge.settimeout(None)
            bridge.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except Exception as e:
            self.send_error(503, f"Servidor Principal multiplayer offline: {e}")
            return

        accept = base64.b64encode(
            hashlib.sha1((ws_key.strip() + WS_GUID).encode("ascii")).digest()
        ).decode("ascii")
        handshake = (
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
        ).encode("ascii")

        client_sock = self.connection
        try:
            client_sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except Exception:
            pass
        client_sock.sendall(handshake)
        self.close_connection = True

        ws_write_lock = threading.Lock()
        stop_event = threading.Event()

        def bridge_to_ws():
            try:
                while not stop_event.is_set():
                    hdr = _recv_exact(bridge, 4)
                    if hdr is None:
                        break
                    (frame_len,) = struct.unpack("!I", hdr)
                    if frame_len > 64 * 1024 * 1024:
                        break
                    payload = _recv_exact(bridge, frame_len) if frame_len > 0 else b""
                    if payload is None:
                        break
                    with ws_write_lock:
                        _ws_send_frame(client_sock, ws_opcode, payload)
            except Exception:
                pass
            finally:
                stop_event.set()
                try:
                    with ws_write_lock:
                        _ws_send_frame(client_sock, 0x8, b"")
                except Exception:
                    pass
                try:
                    client_sock.shutdown(socket.SHUT_RDWR)
                except Exception:
                    pass

        pump_thread = threading.Thread(target=bridge_to_ws, daemon=True)
        pump_thread.start()

        try:
            while not stop_event.is_set():
                opcode, payload = _ws_read_message(client_sock)
                if opcode is None or opcode == 0x8:
                    break
                if opcode == 0x9:
                    with ws_write_lock:
                        _ws_send_frame(client_sock, 0xA, payload or b"")
                    continue
                if payload is not None:
                    bridge.sendall(struct.pack("!I", len(payload)) + payload)
        except Exception:
            pass
        finally:
            stop_event.set()
            try:
                bridge.close()
            except Exception:
                pass

    def do_GET(self):
        parsed_path = self.path.split("?", 1)[0]

        if parsed_path == "/ws":
            self._handle_websocket_proxy(BRIDGE_PORT, 0x2)
            return

        if parsed_path == "/ws-battle":
            self._handle_websocket_proxy(BATTLE_PORT, 0x1)
            return

        if parsed_path == "/api/auth/me":
            cks = self._parse_req_cookies()
            tok = cks.get("sb_access_token", "")
            ref = cks.get("sb_refresh_token", "")
            if tok.startswith("local:"):
                em = tok[6:]
                self._send_json(200, {"ok": True, "authenticated": True, "user": {"id": em, "email": em, "isAdmin": em == "admin@teste.com"}})
                return
            if tok:
                supa = self._supabase_auth_req("user", method="GET", user_token=tok)
                if supa and supa[0] == 200 and supa[1].get("id"):
                    u = supa[1]
                    app_meta = u.get("app_metadata") or {}
                    self._send_json(200, {"ok": True, "authenticated": True, "user": {"id": u["id"], "email": u.get("email", ""), "isAdmin": app_meta.get("role") == "admin"}})
                    return
            if ref:
                supa = self._supabase_auth_req("token?grant_type=refresh_token", method="POST", body={"refresh_token": ref})
                if supa and supa[0] == 200 and supa[1].get("access_token") and supa[1].get("user"):
                    u = supa[1]["user"]
                    app_meta = u.get("app_metadata") or {}
                    self._send_json(200, {"ok": True, "authenticated": True, "user": {"id": u["id"], "email": u.get("email", ""), "isAdmin": app_meta.get("role") == "admin"}}, self._make_auth_cookies(supa[1]["access_token"], supa[1].get("refresh_token", "")))
                    return
            self._send_json(401, {"ok": False, "authenticated": False, "user": None})
            return

        if parsed_path == "/api/config":
            supa_url = get_env("SUPABASE_URL", "https://pcreesxwkfvknsgkmnju.supabase.co")
            supa_pub = get_env("SUPABASE_PUBLISHABLE_KEY") or get_env("SUPABASE_ANON_KEY", "")
            pak_url = get_env("PACKED_PAK_URL", "")
            pak_manifest = get_env("PACKED_PAK_MANIFEST_URL", "")
            game_ws_url = get_env("GAME_WS_URL", "")
            cfg = {
                "gameName": "SpaceBound",
                "buildVersion": "v19",
                "supabaseUrl": supa_url,
                "supabasePublishableKey": supa_pub,
                "supabaseAnonKey": supa_pub,
                "authRequired": True,
                "packedPakUrl": pak_url,
                "packedPakManifestUrl": pak_manifest,
                "packedPakSize": LOCAL_PAK_PATH.stat().st_size if LOCAL_PAK_PATH.is_file() else 0,
                "gameWsUrl": game_ws_url,
                "multiplayerMode": "local",
            }
            payload = json.dumps(cfg).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        if parsed_path == "/api/server-status":
            status = {"ready": False, "clients": 0}
            try:
                no_proxy_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
                with no_proxy_opener.open(f"http://{BRIDGE_HOST}:{STATUS_PORT}/status", timeout=1.5) as resp:
                    status = json.loads(resp.read().decode("utf-8"))
            except Exception:
                pass
            payload = json.dumps(status).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        if parsed_path == "/api/db/state":
            with DB_LOCK:
                conn = sqlite3.connect(str(LOCAL_DB_PATH))
                try:
                    rows = conn.execute("SELECT path, content_b64 FROM storage_files").fetchall()
                    acc_rows = conn.execute("SELECT email, storage_dir FROM accounts").fetchall()
                finally:
                    conn.close()
            files = {r[0]: r[1] for r in rows}
            accounts = [{"email": r[0], "storageDir": r[1]} for r in acc_rows]
            payload = json.dumps({"ok": True, "files": files, "accounts": accounts}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        if parsed_path == "/api/pak-info":
            exists = LOCAL_PAK_PATH.is_file()
            size = LOCAL_PAK_PATH.stat().st_size if exists else 0
            payload = json.dumps({
                "available": exists,
                "size": size,
                "filename": "packed.pak",
                "header": "SBAsset6",
                "standalone": True,
            }).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        if parsed_path == "/packed.pak":
            if not LOCAL_PAK_PATH.is_file():
                self.send_error(404, "packed.pak nao encontrado na pasta web/.")
                return
            file_size = LOCAL_PAK_PATH.stat().st_size
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(file_size))
            self.end_headers()
            with open(LOCAL_PAK_PATH, "rb") as f:
                while True:
                    chunk = f.read(4 * 1024 * 1024)
                    if not chunk:
                        break
                    try:
                        self.wfile.write(chunk)
                    except (BrokenPipeError, ConnectionResetError):
                        break
            return

        # Serve arquivos de audio (ex: /audio/ncpd_prowl.mp3) com suporte a HTTP Range (206) para streaming instantaneo e loop
        if parsed_path.startswith("/audio/") and parsed_path.lower().endswith(".mp3"):
            audio_target = (ROOT_DIR / parsed_path.lstrip("/")).resolve()
            if str(audio_target).startswith(str((ROOT_DIR / "audio").resolve())) and audio_target.is_file():
                file_size = audio_target.stat().st_size
                range_hdr = self.headers.get("Range")
                start, end = 0, file_size - 1
                status_code = 200
                if range_hdr and range_hdr.startswith("bytes="):
                    try:
                        spec = range_hdr.split("=", 1)[1].split(",", 1)[0].strip()
                        p0, p1 = spec.split("-", 1)
                        if p0:
                            start = int(p0)
                        if p1:
                            end = min(file_size - 1, int(p1))
                        if start <= end < file_size:
                            status_code = 206
                    except Exception:
                        start, end, status_code = 0, file_size - 1, 200
                length = end - start + 1
                self.send_response(status_code)
                self.send_header("Content-Type", "audio/mpeg")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Length", str(length))
                if status_code == 206:
                    self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
                self.end_headers()
                with open(audio_target, "rb") as f:
                    f.seek(start)
                    remaining = length
                    while remaining > 0:
                        chunk = f.read(min(512 * 1024, remaining))
                        if not chunk:
                            break
                        try:
                            self.wfile.write(chunk)
                        except (BrokenPipeError, ConnectionResetError):
                            break
                        remaining -= len(chunk)
                return

        # Serve binarios Wasm de web/ ou de OpenStarbound/dist/
        rel_name = parsed_path.lstrip("/")
        if rel_name in ("starbound.js", "starbound.wasm", "starbound.data", "starbound.worker.js"):
            web_file = ROOT_DIR / rel_name
            dist_file = DIST_DIR / rel_name
            target = web_file if web_file.is_file() else dist_file
            if target.is_file():
                file_size = target.stat().st_size
                self.send_response(200)
                self.send_header("Content-Type", self.guess_type(str(target)))
                self.send_header("Content-Length", str(file_size))
                self.end_headers()
                with open(target, "rb") as f:
                    while True:
                        chunk = f.read(1024 * 1024)
                        if not chunk:
                            break
                        try:
                            self.wfile.write(chunk)
                        except (BrokenPipeError, ConnectionResetError):
                            break
                return

        return super().do_GET()


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    ssl_context = None

    def process_request_thread(self, request, client_address):
        if self.ssl_context is not None:
            try:
                request.settimeout(15.0)
                request = self.ssl_context.wrap_socket(request, server_side=True)
                request.settimeout(None)
            except (ssl.SSLError, OSError):
                try:
                    self.shutdown_request(request)
                except Exception:
                    pass
                return
        super().process_request_thread(request, client_address)


def main():
    init_local_db()
    parser = argparse.ArgumentParser(description="Servidor Web Standalone para SpaceBound Online (Desktop & Mobile)")
    parser.add_argument("--port", type=int, default=8080, help="Porta HTTP/HTTPS (padrao: 8080)")
    parser.add_argument("--host", type=str, default="0.0.0.0", help="Host (padrao: 0.0.0.0 para PC + Mobile na rede)")
    parser.add_argument("--https", action="store_true", help="Ativa HTTPS com certificado local autoassinado (recomendado para jogar no celular via Wi-Fi)")
    parser.add_argument("--self-test", action="store_true", help="Executa auto-teste e encerra")
    args = parser.parse_args()

    lan_ips = get_local_lan_ips()
    server = ThreadedHTTPServer((args.host, args.port), StarboundWebHandler)
    scheme = "http"
    if args.https:
        cert_path, key_path = ensure_self_signed_cert(lan_ips)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=str(cert_path), keyfile=str(key_path))
        server.ssl_context = ctx
        scheme = "https"

    display_host = "127.0.0.1" if args.host in ("0.0.0.0", "") else args.host
    url = f"{scheme}://{display_host}:{args.port}"
    print(f"[SpaceBound Online] Servidor iniciado em {url}")
    if args.host == "0.0.0.0" and lan_ips:
        for ip in lan_ips:
            print(f"[SpaceBound Online] Acesso na rede local (Mobile/Wi-Fi): {scheme}://{ip}:{args.port}")
        if not args.https:
            print("[Dica Mobile] Para jogar pelo celular via Wi-Fi com SharedArrayBuffer/OPFS, inicie com --https ou use USB: adb reverse tcp:8080 tcp:8080")
    print(f"[SpaceBound Online] Banco de Dados Local SQLite: {LOCAL_DB_PATH}")
    print(f"[SpaceBound Online] Asset bundle local (web/packed.pak): {LOCAL_PAK_PATH.is_file()}")

    if args.self_test:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            with opener.open(f"{url}/api/pak-info") as resp:
                coop = resp.headers.get("Cross-Origin-Opener-Policy")
                coep = resp.headers.get("Cross-Origin-Embedder-Policy")
                body = json.loads(resp.read().decode("utf-8"))
                print(f"[Self-Test] /api/pak-info HTTP {resp.status} COOP={coop} COEP={coep} body={body}")
                assert coop == "same-origin", f"COOP invalido: {coop}"
                assert coep == "require-corp", f"COEP invalido: {coep}"
            with opener.open(f"{url}/api/config") as resp:
                cfg = json.loads(resp.read().decode("utf-8"))
                print(f"[Self-Test] /api/config HTTP {resp.status} gameName={cfg.get('gameName')} build={cfg.get('buildVersion')}")
                assert cfg.get("gameName") == "SpaceBound"
            with opener.open(f"{url}/") as resp:
                html = resp.read().decode("utf-8")
                assert "<title>SpaceBound</title>" in html, "Titulo da aba nao eh SpaceBound!"
                print(f"[Self-Test] / index.html HTTP {resp.status} ({len(html)} bytes, title=SpaceBound OK)")
        finally:
            server.shutdown()
            server.server_close()
        return

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[SpaceBound Online] Encerrando servidor...")
        server.server_close()


if __name__ == "__main__":
    main()
