-- ============================================================================
-- SpaceBound — Schema Principal do Banco de Dados (Supabase PostgreSQL)
-- Projeto Supabase: pcreesxwkfvknsgkmnju
-- Execute no SQL Editor do Supabase ou via Supabase CLI / MCP.
-- ============================================================================

-- 1. Contas de Jogadores (Login, Senha Hash, Diretório de Save e Permissão Admin)
CREATE TABLE IF NOT EXISTS public.sb_accounts (
  email TEXT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  storage_dir TEXT NOT NULL DEFAULT 'player',
  role TEXT NOT NULL DEFAULT 'player',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Arquivos de Save Sincronizados (/storage/accounts_db.json, personagens, metadados)
CREATE TABLE IF NOT EXISTS public.sb_storage_files (
  path TEXT PRIMARY KEY,
  owner_email TEXT,
  content_b64 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sb_storage_files_owner
  ON public.sb_storage_files (owner_email);

-- 3. Jogadores Online / Telemetria Galáctica (Opcional / Auditoria de Sessão)
CREATE TABLE IF NOT EXISTS public.sb_players_online (
  player_uuid TEXT PRIMARY KEY,
  player_name TEXT NOT NULL,
  email TEXT,
  world_id TEXT,
  system_coord TEXT,
  ship_coord TEXT,
  flying BOOLEAN NOT NULL DEFAULT FALSE,
  has_ship BOOLEAN NOT NULL DEFAULT FALSE,
  ship_destroyed BOOLEAN NOT NULL DEFAULT FALSE,
  ship_seized BOOLEAN NOT NULL DEFAULT FALSE,
  wanted_stars INTEGER NOT NULL DEFAULT 0,
  team_uuid TEXT,
  last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Histórico de Batalhas Espaciais 2D (Galáctica e Planetária)
CREATE TABLE IF NOT EXISTS public.sb_battles (
  id BIGSERIAL PRIMARY KEY,
  battle_ref TEXT UNIQUE,
  mode TEXT NOT NULL CHECK (mode IN ('GALACTICA', 'PLANETARIA')),
  attacker_uuid TEXT NOT NULL,
  defender_uuid TEXT NOT NULL,
  winner_uuid TEXT,
  reward_pixels INTEGER NOT NULL DEFAULT 250,
  status TEXT NOT NULL DEFAULT 'COUNTDOWN',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

-- 5. Nós de Servidor Dedicado Conectados ao Canal Supabase Realtime
CREATE TABLE IF NOT EXISTS public.sb_server_nodes (
  node_id TEXT PRIMARY KEY,
  server_name TEXT NOT NULL DEFAULT 'SpaceBound - Principal',
  status TEXT NOT NULL DEFAULT 'online',
  clients_count INTEGER NOT NULL DEFAULT 0,
  transport TEXT NOT NULL DEFAULT 'supabase-realtime',
  ws_url TEXT,
  last_heartbeat TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Row Level Security (RLS)
-- As rotas Serverless do Vercel (/api/*) utilizam SUPABASE_SERVICE_ROLE_KEY (bypass seguro de RLS),
-- protegendo senhas e arquivos de save contra acesso direto não autorizado pelo navegador.
ALTER TABLE public.sb_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sb_storage_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sb_players_online ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sb_battles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sb_server_nodes ENABLE ROW LEVEL SECURITY;

-- Leitura pública apenas do status dos nós de servidor online
DROP POLICY IF EXISTS "Public read server nodes" ON public.sb_server_nodes;
CREATE POLICY "Public read server nodes"
  ON public.sb_server_nodes
  FOR SELECT
  USING (true);

-- Bucket público opcional para assets particionados (packed_manifest.json + packed.partXXX)
INSERT INTO storage.buckets (id, name, public)
VALUES ('spacebound-assets', 'spacebound-assets', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read spacebound-assets" ON storage.objects;
CREATE POLICY "Public read spacebound-assets"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'spacebound-assets');
