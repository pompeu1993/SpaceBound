import { setCommonHeaders } from './_supabase.js';

export default async function handler(req, res) {
  setCommonHeaders(res, 'no-store');
  const url = process.env.PACKED_PAK_URL || '';
  const manifestUrl = process.env.PACKED_PAK_MANIFEST_URL || '';
  let size = Number(process.env.PACKED_PAK_SIZE || 0);

  if (!size && manifestUrl) {
    try {
      const mRes = await fetch(manifestUrl);
      if (mRes.ok) {
        const m = await mRes.json();
        size = Number(m.totalSize || 0);
      }
    } catch {}
  } else if (!size && url) {
    try {
      const head = await fetch(url, { method: 'HEAD' });
      if (head.ok) {
        size = Number(head.headers.get('content-length') || 0);
      }
    } catch {}
  }

  const available = Boolean(url || manifestUrl);
  res.status(200).json({
    available,
    url: url || null,
    manifestUrl: manifestUrl || null,
    size,
    filename: 'packed.pak',
    header: 'SBAsset6',
    standalone: true,
  });
}
