-- ============================================================================
-- SpaceBound — Schema de Banco de Dados, Supabase Auth & RLS Seguro
-- Projeto Supabase: pcreesxwkfvknsgkmnju
-- Segue as boas práticas Supabase/Postgres 2026:
--   - RLS ativado em todas as tabelas em schema exposto (public)
--   - Isolamento por usuário via (select auth.uid()) = user_id (otimizado com initPlan)
--   - Índices B-tree em todas as colunas user_id usadas em RLS / FKs
--   - Privilégios explícitos mínimos (GRANT) por role (sem acesso amplo a anon)
--   - UPDATE sempre com USING + WITH CHECK (evita reatribuição de user_id)
--   - Autorização admin via app_metadata (nunca user_metadata)
-- ============================================================================

-- 1. Perfis de Jogadores vinculados ao Supabase Auth (auth.users)
CREATE TABLE IF NOT EXISTS public.sb_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT,
  storage_dir TEXT NOT NULL DEFAULT 'player',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sb_profiles_email
  ON public.sb_profiles (email);

-- 2. Arquivos de Save Isolados por Usuário (/storage/... sincronizados no cloud)
CREATE TABLE IF NOT EXISTS public.sb_storage_files (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  content_b64 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0 CHECK (size_bytes >= 0 AND size_bytes <= 4194304),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, path)
);

CREATE INDEX IF NOT EXISTS idx_sb_storage_files_user_id
  ON public.sb_storage_files (user_id);

-- 3. Telemetria de Jogadores Online (opcional / auditoria)
CREATE TABLE IF NOT EXISTS public.sb_players_online (
  player_uuid TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  player_name TEXT NOT NULL,
  world_id TEXT,
  system_coord TEXT,
  ship_coord TEXT,
  flying BOOLEAN NOT NULL DEFAULT FALSE,
  has_ship BOOLEAN NOT NULL DEFAULT FALSE,
  ship_destroyed BOOLEAN NOT NULL DEFAULT FALSE,
  ship_seized BOOLEAN NOT NULL DEFAULT FALSE,
  wanted_stars INTEGER NOT NULL DEFAULT 0 CHECK (wanted_stars >= 0 AND wanted_stars <= 5),
  team_uuid TEXT,
  last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sb_players_online_user_id
  ON public.sb_players_online (user_id);

-- 4. Histórico de Batalhas Espaciais 2D (Galáctica e Planetária)
CREATE TABLE IF NOT EXISTS public.sb_battles (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  battle_ref TEXT UNIQUE,
  mode TEXT NOT NULL CHECK (mode IN ('GALACTICA', 'PLANETARIA')),
  attacker_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  defender_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  winner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reward_pixels INTEGER NOT NULL DEFAULT 250 CHECK (reward_pixels >= 0),
  status TEXT NOT NULL DEFAULT 'COUNTDOWN' CHECK (status IN ('COUNTDOWN', 'FIGHTING', 'ENDED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_sb_battles_attacker_user_id
  ON public.sb_battles (attacker_user_id);
CREATE INDEX IF NOT EXISTS idx_sb_battles_defender_user_id
  ON public.sb_battles (defender_user_id);

-- 5. Nós de Servidor Dedicado Conectados ao Supabase Realtime
CREATE TABLE IF NOT EXISTS public.sb_server_nodes (
  node_id TEXT PRIMARY KEY,
  server_name TEXT NOT NULL DEFAULT 'SpaceBound - Principal',
  status TEXT NOT NULL DEFAULT 'online',
  clients_count INTEGER NOT NULL DEFAULT 0 CHECK (clients_count >= 0),
  transport TEXT NOT NULL DEFAULT 'supabase-realtime',
  ws_url TEXT,
  last_heartbeat TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- Privilégios Explícitos Mínimos (Least Privilege — Data API 2026)
-- ============================================================================
REVOKE ALL ON public.sb_profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.sb_storage_files FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.sb_players_online FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.sb_battles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.sb_server_nodes FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE ON public.sb_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sb_storage_files TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sb_players_online TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.sb_battles TO authenticated;
GRANT SELECT ON public.sb_server_nodes TO anon, authenticated;

-- ============================================================================
-- Row Level Security (RLS) com (select auth.uid()) para alta performance
-- ============================================================================
ALTER TABLE public.sb_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sb_storage_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sb_players_online ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sb_battles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sb_server_nodes ENABLE ROW LEVEL SECURITY;

-- sb_profiles: cada usuário acessa/atualiza apenas o próprio perfil
DROP POLICY IF EXISTS "sb_profiles_select_own" ON public.sb_profiles;
CREATE POLICY "sb_profiles_select_own"
  ON public.sb_profiles FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "sb_profiles_insert_own" ON public.sb_profiles;
CREATE POLICY "sb_profiles_insert_own"
  ON public.sb_profiles FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "sb_profiles_update_own" ON public.sb_profiles;
CREATE POLICY "sb_profiles_update_own"
  ON public.sb_profiles FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- sb_storage_files: isolamento total de saves por usuário autenticado
DROP POLICY IF EXISTS "sb_storage_files_select_own" ON public.sb_storage_files;
CREATE POLICY "sb_storage_files_select_own"
  ON public.sb_storage_files FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "sb_storage_files_insert_own" ON public.sb_storage_files;
CREATE POLICY "sb_storage_files_insert_own"
  ON public.sb_storage_files FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "sb_storage_files_update_own" ON public.sb_storage_files;
CREATE POLICY "sb_storage_files_update_own"
  ON public.sb_storage_files FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "sb_storage_files_delete_own" ON public.sb_storage_files;
CREATE POLICY "sb_storage_files_delete_own"
  ON public.sb_storage_files FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- sb_players_online: autenticados podem ver jogadores online; apenas o dono altera sua linha
DROP POLICY IF EXISTS "sb_players_online_select_auth" ON public.sb_players_online;
CREATE POLICY "sb_players_online_select_auth"
  ON public.sb_players_online FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "sb_players_online_insert_own" ON public.sb_players_online;
CREATE POLICY "sb_players_online_insert_own"
  ON public.sb_players_online FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "sb_players_online_update_own" ON public.sb_players_online;
CREATE POLICY "sb_players_online_update_own"
  ON public.sb_players_online FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "sb_players_online_delete_own" ON public.sb_players_online;
CREATE POLICY "sb_players_online_delete_own"
  ON public.sb_players_online FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- sb_battles: apenas participantes veem ou atualizam a batalha
DROP POLICY IF EXISTS "sb_battles_select_participants" ON public.sb_battles;
CREATE POLICY "sb_battles_select_participants"
  ON public.sb_battles FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = attacker_user_id OR (SELECT auth.uid()) = defender_user_id);

DROP POLICY IF EXISTS "sb_battles_insert_attacker" ON public.sb_battles;
CREATE POLICY "sb_battles_insert_attacker"
  ON public.sb_battles FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = attacker_user_id);

DROP POLICY IF EXISTS "sb_battles_update_participants" ON public.sb_battles;
CREATE POLICY "sb_battles_update_participants"
  ON public.sb_battles FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = attacker_user_id OR (SELECT auth.uid()) = defender_user_id)
  WITH CHECK ((SELECT auth.uid()) = attacker_user_id OR (SELECT auth.uid()) = defender_user_id);

-- sb_server_nodes: leitura pública de status (escrita apenas via secret/service_role no servidor dedicado)
DROP POLICY IF EXISTS "sb_server_nodes_select_public" ON public.sb_server_nodes;
CREATE POLICY "sb_server_nodes_select_public"
  ON public.sb_server_nodes FOR SELECT
  TO anon, authenticated
  USING (true);

-- Bucket público de leitura para assets particionados (upload feito via secret/service_role)
INSERT INTO storage.buckets (id, name, public)
VALUES ('spacebound-assets', 'spacebound-assets', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "spacebound_assets_public_read" ON storage.objects;
CREATE POLICY "spacebound_assets_public_read"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'spacebound-assets');
