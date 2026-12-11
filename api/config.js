import { getSupabaseConfig, setCommonHeaders } from './_supabase.js';

export default function handler(req, res) {
  setCommonHeaders(res, 'no-store');
  const { url, anonKey } = getSupabaseConfig();
  const packedPakUrl = process.env.PACKED_PAK_URL || '';
  const packedPakManifestUrl = process.env.PACKED_PAK_MANIFEST_URL || '';
  const packedPakSize = Number(process.env.PACKED_PAK_SIZE || 0);
  const gameWsUrl = process.env.GAME_WS_URL || '';

  const multiplayerMode = gameWsUrl
    ? 'wss'
    : (url && anonKey ? 'supabase' : 'local');

  res.status(200).json({
    gameName: 'SpaceBound',
    buildVersion: 'v18',
    supabaseUrl: url,
    supabaseAnonKey: anonKey,
    packedPakUrl,
    packedPakManifestUrl,
    packedPakSize,
    gameWsUrl,
    multiplayerMode,
  });
}
