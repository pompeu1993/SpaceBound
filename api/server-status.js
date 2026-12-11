import { setCommonHeaders, supabaseRest } from './_supabase.js';

export default async function handler(req, res) {
  setCommonHeaders(res, 'no-store');
  const cutoffIso = new Date(Date.now() - 45000).toISOString();
  // Least privilege: leitura pública via publishable/anon key (política RLS sb_server_nodes_select_public)
  const r = await supabaseRest(
    `sb_server_nodes?last_heartbeat=gte.${encodeURIComponent(cutoffIso)}&select=node_id,server_name,status,clients_count,transport,ws_url,last_heartbeat`,
    { useServiceKey: false }
  );

  const nodes = r.ok && Array.isArray(r.data) ? r.data : [];
  const totalClients = nodes.reduce((sum, n) => sum + (Number(n.clients_count) || 0), 0);

  res.status(200).json({
    ready: nodes.length > 0,
    clients: totalClients,
    nodes,
    transport: nodes.length > 0 ? (nodes[0].transport || 'supabase-realtime') : 'offline',
  });
}
