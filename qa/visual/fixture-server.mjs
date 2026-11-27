// The new storefront also fetches catalog offers during server rendering.
import http from 'node:http';
import { apiFixture } from './fixtures.mjs';
const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const path = req.url;
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
  const result = apiFixture('/api' + path, req.method, body ?? {}, {});
  if (!result) console.error('Missing SSR fixture', req.method, path);
  res.writeHead(result?.[0] ?? 501, { 'content-type': 'application/json' });
  res.end(JSON.stringify(result?.[1] ?? { code: 'VISUAL_FIXTURE_MISSING' }));
});
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port));
