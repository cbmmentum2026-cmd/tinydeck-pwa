/**
 * Vercel serverless proxy for Google Sheets CSV downloads.
 *
 * Mobile Safari (and its fetch/redirect handling) can fail to download the
 * published-sheet CSV directly, so the client fetches
 * `/api/sheets?url=<encoded_sheet_url>` and this function fetches the sheet
 * server-side instead.
 */
export default async function handler(req, res) {
  let rawUrl = req.query ? req.query.url : undefined;
  if (!rawUrl) {
    try {
      rawUrl = new URL(req.url || '', 'http://localhost').searchParams.get('url');
    } catch {
      rawUrl = undefined;
    }
  }
  const target = Array.isArray(rawUrl) ? rawUrl[0] : rawUrl;

  if (!target) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(400).json({ error: 'Missing url query parameter' });
    return;
  }

  let parsed;
  try {
    parsed = new URL(target);
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    res.status(400).json({ error: 'Invalid url' });
    return;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    res.setHeader('Cache-Control', 'no-store');
    res.status(400).json({ error: 'Only http(s) sheet URLs are supported' });
    return;
  }

  try {
    const upstream = await fetch(parsed.toString(), {
      redirect: 'follow',
      headers: { Accept: 'text/csv, text/plain, */*' },
    });
    const body = await upstream.text();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.status(upstream.ok ? 200 : upstream.status).send(body);
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
}
