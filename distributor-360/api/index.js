import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createHash, timingSafeEqual } from 'node:crypto';
import { buildServer } from '../lib/mcp.js';
import { route } from '../lib/web.js';

const hash = s => createHash('sha256').update(s).digest();
const same = (a, b) => timingSafeEqual(hash(a), hash(b));

async function readBody(req) {
  if (req.body !== undefined) return req.body; // Vercel may have parsed it already
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 100_000) throw new Error('Body too large');
  }
  return data;
}

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'same-origin', ...headers });
  res.end(body);
};

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, 'http://x');
    const rewritten = url.searchParams.get('__path');
    const path = rewritten === null ? url.pathname : '/' + rewritten;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const baseUrl = `${req.headers['x-forwarded-proto'] || 'http'}://${host}`;
    const { APP_PASSWORD, MCP_KEY } = process.env;
    if (!APP_PASSWORD || !MCP_KEY) return send(res, 500, 'Set APP_PASSWORD and MCP_KEY in your environment variables, then redeploy.');

    if (path.startsWith('/mcp/')) {
      if (!same(path.slice(5), MCP_KEY)) return send(res, 404, 'Not found');
      if (req.method !== 'POST') return send(res, 405, 'Method not allowed', { allow: 'POST' });
      const raw = await readBody(req);
      const server = buildServer(baseUrl);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => { transport.close(); server.close(); });
      await server.connect(transport);
      return await transport.handleRequest(req, res, typeof raw === 'string' ? JSON.parse(raw) : raw);
    }

    const isPublic = path.startsWith('/o/');
    if (!isPublic) {
      const given = Buffer.from((req.headers.authorization || '').replace(/^Basic /, ''), 'base64').toString();
      if (!same(given, `demo:${APP_PASSWORD}`)) return send(res, 401, 'Sign in required', { 'www-authenticate': 'Basic realm="Distributor 360"' });
    }

    let form;
    if (req.method === 'POST') {
      const { origin } = req.headers;
      if (origin && origin !== 'null' && new URL(origin).host !== host) return send(res, 403, 'Forbidden');
      const raw = await readBody(req);
      form = new URLSearchParams(Buffer.isBuffer(raw) ? raw.toString() : raw);
    }
    const out = await route(req.method, path, form, baseUrl);
    if (!out) return send(res, 404, 'Not found');
    if (out.redirect) return send(res, 303, '', { location: out.redirect });
    send(res, 200, out.html);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, 'Something went wrong. Check the server logs.');
  }
}
