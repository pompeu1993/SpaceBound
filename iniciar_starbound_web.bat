@echo off
chcp 65001 >nul
title SpaceBound Online - Servidor Principal Multiplayer + Web
cd /d "%~dp0"

echo ====================================================================
echo  SpaceBound Online - Iniciando Servidor Principal Multiplayer
echo ====================================================================
echo.

echo [1/3] Iniciando Servidor Dedicado Compartilhado (UniverseServer)...
start "SpaceBound Dedicated Server" /MIN "%~dp0tools\node24\node.exe" "%~dp0web\starbound_server_host.mjs"

echo [2/3] Iniciando Servidor Web HTTP + WebSocket (Porta 8080 - PC)...
start "SpaceBound Web HTTP 8080" /MIN "%~dp0tools\pyenv\Scripts\python.exe" -u "%~dp0web\server.py" --host 0.0.0.0 --port 8080

echo [3/3] Iniciando Servidor Web HTTPS + WebSocket (Porta 8443 - Celular)...
start "SpaceBound Web HTTPS 8443" /MIN "%~dp0tools\pyenv\Scripts\python.exe" -u "%~dp0web\server.py" --host 0.0.0.0 --port 8443 --https

echo.
echo [OK] Todos os servidores foram iniciados!
echo  - PC:      http://localhost:8080
echo  - Celular: https://192.168.0.73:8443 (mesmo Wi-Fi)
echo.
pause
