# SpaceBound

**SpaceBound** é um jogo espacial multiplayer em **Português (PT-BR)** compilado em **WebAssembly + WebGL2**, com suporte para **PC e Mobile (Android & iOS)**, banco de dados **Supabase PostgreSQL**, multiplayer em tempo real via **Supabase Realtime** e hospedagem no **Vercel**.

## Recursos Principais
- **Carregamento Rápido e Inteligente:** Instala o pacote de assets automaticamente na 1ª execução (cache persistente OPFS com suporte a Desktop, Android Chrome e iOS Safari + fallback IndexedDB) e inicia direto sem baixar novamente nas próximas visitas.
- **Pronto para Mobile Online (Vercel HTTPS):** Cabeçalhos `COOP/COEP` configurados em `vercel.json` + fallback `coi-serviceworker.js` desbloqueiam WebAssembly multi-thread nativamente em Android e iOS sobre HTTPS.
- **Banco de Dados no Supabase (`pcreesxwkfvknsgkmnju`):** Contas, personagens, saves e status de nós do servidor via rotas serverless `/api/db/*`.
- **Multiplayer pelo Supabase Realtime:**
  - Encontros Galácticos/Planetários, Painel de Ataque, Alerta de 15s e Arena Espacial 2D Top-Down 100% serverless via Supabase Realtime Presence & Broadcast.
  - Túnel binário em tempo real conectando jogadores do Vercel ao servidor dedicado `web/starbound_server_host.mjs` sem precisar abrir portas no roteador.

## Passo a Passo de Deploy (Supabase + Vercel)

### 1. Banco de Dados no Supabase
Execute o script [`supabase/migrations/001_spacebound_schema.sql`](supabase/migrations/001_spacebound_schema.sql) no **SQL Editor** do projeto `pcreesxwkfvknsgkmnju` no Supabase.

### 2. Enviar `packed.pak` (Assets do Jogo)
Por ter ~860 MB (acima do limite de 100 MB do GitHub), `web/packed.pak` não vai para o repositório Git.
Configure `.env` (baseado em `.env.example`) e execute:
```bash
npm run split:pak -- --upload
```
Isso particiona `packed.pak` em blocos de 40 MB e envia para o bucket público `spacebound-assets` no Supabase Storage com `packed_manifest.json` (ou informe uma URL direta em `PACKED_PAK_URL`, como Cloudflare R2).

### 3. Configurar Variáveis de Ambiente no Vercel
Conecte o repositório `https://github.com/pompeu1993/SpaceBound.git` no Vercel e configure:
- `SUPABASE_URL` = `https://pcreesxwkfvknsgkmnju.supabase.co`
- `SUPABASE_ANON_KEY` = *(Anon Key do Supabase)*
- `SUPABASE_SERVICE_ROLE_KEY` = *(Service Role Key do Supabase)*
- `PACKED_PAK_MANIFEST_URL` = `https://pcreesxwkfvknsgkmnju.supabase.co/storage/v1/object/public/spacebound-assets/packed_manifest.json` *(ou `PACKED_PAK_URL`)*
- `PACKED_PAK_SIZE` = `902276966`

### 4. Conectar o Servidor do Universo Multiplayer ao Supabase
Com o `.env` preenchido, inicie o servidor dedicado:
```bash
npm run start:server
```
Ele conectará automaticamente ao canal `realtime:spacebound-net-lobby` do Supabase para atender todos os jogadores online do Vercel (PC e Mobile).
