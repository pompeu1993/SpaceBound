export default function handler(req, res) {
  if (req.method === 'POST' && req.body && Array.isArray(req.body.lines)) {
    for (const line of req.body.lines.slice(0, 30)) {
      console.log(`[SPACEBOUND-CLIENT] ${String(line).slice(0, 500)}`);
    }
  }
  res.status(204).end();
}
