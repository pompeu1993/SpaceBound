import { getSupabaseConfig, setCommonHeaders } from './_supabase.js';

export default function handler(req, res) {
  setCommonHeaders(res, 'no-store');
  const { url, publishableKey } = getSupabaseConfig();
  const packedPakUrl = process.env.PACKED_PAK_URL || '';
  const packedPakManifestUrl = process.env.PACKED_PAK_MANIFEST_URL || '';
  const packedPakSize = Number(process.env.PACKED_PAK_SIZE || 0);
  const gameWsUrl = process.env.GAME_WS_URL || '';
  const supabaseReady = Boolean(url && publishableKey);

  const multiplayerMode = gameWsUrl
    ? 'wss'
    : (supabaseReady ? 'supabase' : 'local');

  res.status(200).json({
    gameName: 'SpaceBound',
    buildVersion: 'v19',
    supabaseUrl: url,
    supabasePublishableKey: publishableKey,
    supabaseAnonKey: publishableKey,
    authRequired: supabaseReady,
    packedPakUrl,
    packedPakManifestUrl,
    packedPakSize,
    gameWsUrl,
    multiplayerMode,
  });
}
