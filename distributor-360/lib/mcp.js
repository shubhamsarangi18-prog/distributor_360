import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { q, tx, today } from './db.js';

const reply = data => ({ content: [{ type: 'text', text: JSON.stringify(data) }] });
const fail = msg => ({ isError: true, content: [{ type: 'text', text: msg }] });

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(s => !isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s), 'Not a real date')
  .describe('YYYY-MM-DD');
const followup = z.object({
  kind: z.enum(['payment', 'visit', 'delivery', 'other']),
  due_date: date,
  amount: z.number().int().positive().optional().describe('Rupees, for payments'),
  note: z.string().max(300).optional()
});

const addFollowup = (run, retailerId, orderId, f) => run(
  'INSERT INTO followups (retailer_id, order_id, kind, due_date, amount, note) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
  [retailerId, orderId, f.kind, f.due_date, f.amount ?? null, f.note ?? '']);

export function buildServer(baseUrl) {
  const server = new McpServer({ name: 'distributor-360', version: '1.0.0' }, {
    instructions: 'Distributor 360 records orders and follow-ups for a distributor. Call get_catalog first to find retailer and product ids and today\'s date. Never guess an id; if a retailer or product is unclear, ask the user. Orders are saved as drafts for a person to check in the app. Share the returned review link.'
  });

  server.registerTool('get_catalog', {
    description: 'List retailers, products with prices, and today\'s date in India.',
    inputSchema: {},
    annotations: { readOnlyHint: true }
  }, async () => reply({
    today: today(),
    retailers: await q('SELECT id, name, area FROM retailers ORDER BY name'),
    products: await q('SELECT id, name, unit, price FROM products ORDER BY name')
  }));

  server.registerTool('add_retailer', {
    description: 'Add a new retailer. Only after the user confirms the shop is new.',
    inputSchema: { name: z.string().trim().min(1).max(100), area: z.string().max(100).optional(), phone: z.string().max(20).optional() }
  }, async ({ name, area, phone }) => {
    const found = await q('SELECT id, name, area FROM retailers WHERE lower(name)=lower($1)', [name]);
    if (found.length) return reply({ already_exists: found[0] });
    const [row] = await q('INSERT INTO retailers (name, area, phone) VALUES ($1,$2,$3) RETURNING id, name', [name, area ?? '', phone ?? '']);
    return reply(row);
  });

  server.registerTool('create_order', {
    description: 'Save a draft order, optionally with follow-ups (payment due, next visit). Prices come from the catalog.',
    inputSchema: {
      retailer_id: z.number().int(),
      items: z.array(z.object({ product_id: z.number().int(), qty: z.number().int().min(1).max(10000) })).min(1).max(50),
      salesman: z.string().max(100).optional(),
      note: z.string().max(500).optional().describe('The original visit note'),
      followups: z.array(followup).max(5).optional()
    }
  }, async ({ retailer_id, items, salesman, note, followups }) => {
    const [shop] = await q('SELECT name FROM retailers WHERE id=$1', [retailer_id]);
    if (!shop) return fail('Unknown retailer_id. Call get_catalog.');
    const products = await q('SELECT id, name, unit, price FROM products WHERE id = ANY($1)', [items.map(i => i.product_id)]);
    const byId = new Map(products.map(p => [p.id, p]));
    if (items.some(i => !byId.has(i.product_id))) return fail('Unknown product_id. Call get_catalog.');
    const id = await tx(async c => {
      const run = (s, a) => c.query(s, a);
      const { rows: [o] } = await run('INSERT INTO orders (token, retailer_id, salesman, note) VALUES ($1,$2,$3,$4) RETURNING id',
        [randomBytes(12).toString('hex'), retailer_id, salesman ?? '', note ?? '']);
      for (const i of items)
        await run('INSERT INTO order_items (order_id, product_id, qty, price) VALUES ($1,$2,$3,$4)', [o.id, i.product_id, i.qty, byId.get(i.product_id).price]);
      for (const f of followups ?? []) await addFollowup(run, retailer_id, o.id, f);
      return o.id;
    });
    const lines = items.map(i => { const p = byId.get(i.product_id); return { product: p.name, qty: i.qty, unit: p.unit, amount: i.qty * p.price }; });
    return reply({ order_id: id, status: 'draft', retailer: shop.name, lines, total: lines.reduce((s, l) => s + l.amount, 0),
      followups_saved: followups?.length ?? 0, review_link: `${baseUrl}/orders/${id}` });
  });

  server.registerTool('add_followup', {
    description: 'Add a follow-up for a retailer without an order.',
    inputSchema: { retailer_id: z.number().int(), ...followup.shape }
  }, async ({ retailer_id, ...f }) => {
    if (!(await q('SELECT 1 FROM retailers WHERE id=$1', [retailer_id])).length) return fail('Unknown retailer_id. Call get_catalog.');
    await addFollowup(q, retailer_id, null, f);
    return reply({ saved: true, link: `${baseUrl}/` });
  });

  server.registerTool('get_pending', {
    description: 'Open follow-ups and draft orders waiting for review.',
    inputSchema: {},
    annotations: { readOnlyHint: true }
  }, async () => reply({
    today: today(),
    followups: await q('SELECT r.name AS retailer, f.kind, f.due_date, f.amount, f.note FROM followups f JOIN retailers r ON r.id=f.retailer_id WHERE NOT f.done ORDER BY f.due_date LIMIT 100'),
    draft_orders: await q(`SELECT o.id, r.name AS retailer FROM orders o JOIN retailers r ON r.id=o.retailer_id WHERE o.status='draft' ORDER BY o.id DESC LIMIT 50`)
  }));

  return server;
}
