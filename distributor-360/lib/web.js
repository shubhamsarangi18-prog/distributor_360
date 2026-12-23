import { q, tx, today } from './db.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const rs = n => '₹' + Number(n ?? 0).toLocaleString('en-IN');
const day = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const int = (v, min = 0) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= 10_000_000 ? n : null; };
const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '') && !isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);

const CSS = `
*{box-sizing:border-box}body{margin:0;font:15px/1.45 system-ui,sans-serif;background:#f4f6f8;color:#17202a}
header{background:#0f3d3e;color:#fff;padding:12px 16px;display:flex;gap:18px;flex-wrap:wrap;align-items:center}
header b{font-size:17px;margin-right:auto}header a{color:#fff;text-decoration:none}
main{max-width:820px;margin:auto;padding:16px}h1{font-size:21px}h2{font-size:16px;margin-top:26px}
.card{background:#fff;border:1px solid #dde3e8;border-radius:10px;padding:12px 14px;margin:8px 0}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.row>.grow{flex:1;min-width:160px}
a{color:#0f6b6e}input,select,textarea{font:inherit;padding:7px;border:1px solid #c5ced6;border-radius:6px;max-width:100%}
input[type=number]{width:100px}textarea{width:100%}
button,.btn{font:inherit;border:0;border-radius:6px;padding:8px 14px;background:#0f6b6e;color:#fff;cursor:pointer;text-decoration:none;display:inline-block}
button.alt{background:#e4e9ed;color:#17202a}.tag{font-size:12px;border-radius:20px;padding:2px 9px;background:#fdf0d5}
.tag.confirmed{background:#d8f3dc}.tag.cancelled{background:#eee}.late{color:#b3261e;font-weight:600}.muted{color:#66737f}`;

const page = (title, body, nav = true) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${CSS}</style><header><b>Distributor 360</b>${nav ? '<a href="/">Today</a><a href="/orders">Orders</a><a href="/retailers">Retailers</a><a href="/products">Products</a>' : ''}</header><main>${body}</main></html>`;

const tag = s => `<span class="tag ${esc(s)}">${esc(s)}</span>`;

const ORDER_LIST = `SELECT o.*, r.name AS retailer, COALESCE(sum(i.qty*i.price),0)::int AS total FROM orders o
  JOIN retailers r ON r.id=o.retailer_id LEFT JOIN order_items i ON i.order_id=o.id`;
const orderCards = rows => rows.map(o => `<div class="card row"><span class="grow"><a href="/orders/${o.id}">#${o.id} ${esc(o.retailer)}</a> ${tag(o.status)}${o.acknowledged_at ? ' <span class="muted">✓ seen by retailer</span>' : ''}</span><b>${rs(o.total)}</b></div>`).join('') || '<p class="muted">None yet.</p>';

async function home() {
  const f = await q('SELECT f.*, r.name AS retailer FROM followups f JOIN retailers r ON r.id=f.retailer_id WHERE NOT done ORDER BY due_date, f.id');
  const drafts = await q(`${ORDER_LIST} WHERE o.status='draft' GROUP BY o.id, r.name ORDER BY o.id DESC`);
  const t = today();
  return page('Today', `<h1>Today, ${day(t)}</h1><h2>Orders to check</h2>${orderCards(drafts)}<h2>Pending follow-ups</h2>` +
    (f.map(x => `<form class="card row" method="post" action="/followups/${x.id}"><span class="grow"><b>${esc(x.retailer)}</b> · ${esc(x.kind)} ${x.amount ? rs(x.amount) : ''}<br>
      <span class="${x.due_date <= t ? 'late' : 'muted'}">${x.due_date < t ? 'Overdue' : x.due_date === t ? 'Due today' : 'Due'} ${day(x.due_date)}</span></span>
      <input type="date" name="due_date" value="${x.due_date}" required><input name="note" value="${esc(x.note)}" placeholder="Note">
      <button class="alt" name="action" value="save">Save</button><button name="action" value="done">Done</button></form>`).join('') || '<p class="muted">Nothing pending.</p>'));
}

async function orderPage(id, baseUrl) {
  const [o] = await q(`SELECT o.*, r.name AS retailer, r.area FROM orders o JOIN retailers r ON r.id=o.retailer_id WHERE o.id=$1`, [id]);
  if (!o) return null;
  const items = await q('SELECT i.*, p.name, p.unit FROM order_items i JOIN products p ON p.id=i.product_id WHERE order_id=$1 ORDER BY i.id', [id]);
  const products = await q('SELECT * FROM products ORDER BY name');
  const total = items.reduce((s, i) => s + i.qty * i.price, 0);
  const link = `${baseUrl}/o/${o.token}`;
  return page(`Order #${o.id}`, `<h1>Order #${o.id} · ${esc(o.retailer)} ${tag(o.status)}</h1>
    <p class="muted">${esc(o.area)}${o.salesman ? ' · Salesman: ' + esc(o.salesman) : ''}</p>
    <form method="post" action="/orders/${o.id}">
    ${items.map(i => `<div class="card row"><span class="grow">${esc(i.name)} <span class="muted">per ${esc(i.unit)}</span></span>
      <label>Qty <input type="number" min="0" name="qty_${i.id}" value="${i.qty}" required></label>
      <label>Rate ₹ <input type="number" min="0" name="price_${i.id}" value="${i.price}" required></label><b>${rs(i.qty * i.price)}</b></div>`).join('')}
    <div class="card row"><span class="grow">Add product <select name="new_product"><option value="">None</option>${products.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></span>
      <label>Qty <input type="number" min="1" name="new_qty"></label></div>
    <p><b>Total: ${rs(total)}</b> <span class="muted">(set Qty to 0 to remove a line)</span></p>
    <p><label>Note<textarea name="note" rows="3">${esc(o.note)}</textarea></label></p>
    <div class="row"><button class="alt" name="action" value="save">Save changes</button><button name="action" value="confirmed">Save and confirm</button><button class="alt" name="action" value="cancelled">Cancel order</button></div></form>
    ${o.status === 'confirmed' ? `<div class="card"><b>Retailer link</b><br><a href="${link}">${esc(link)}</a><p><a class="btn" href="https://wa.me/?text=${encodeURIComponent(`Your order #${o.id}: ${link}`)}">Share on WhatsApp</a></p></div>` : ''}`);
}

async function publicOrder(token) {
  const [o] = await q(`SELECT o.*, r.name AS retailer FROM orders o JOIN retailers r ON r.id=o.retailer_id WHERE token=$1 AND status='confirmed'`, [token]);
  if (!o) return null;
  const items = await q('SELECT i.*, p.name, p.unit FROM order_items i JOIN products p ON p.id=i.product_id WHERE order_id=$1 ORDER BY i.id', [o.id]);
  return page(`Order #${o.id}`, `<h1>Order #${o.id} for ${esc(o.retailer)}</h1>
    ${items.map(i => `<div class="card row"><span class="grow">${esc(i.name)}: ${i.qty} ${esc(i.unit)} × ${rs(i.price)}</span><b>${rs(i.qty * i.price)}</b></div>`).join('')}
    <p><b>Total: ${rs(items.reduce((s, i) => s + i.qty * i.price, 0))}</b></p>
    ${o.acknowledged_at ? '<p>✓ You have confirmed this order.</p>' : `<form method="post" action="/o/${esc(token)}"><button>Yes, this order is correct</button></form>`}`, false);
}

const retailers = async () => page('Retailers', `<h1>Retailers</h1>
  <form class="card row" method="post" action="/retailers"><input name="name" placeholder="Shop name" required><input name="area" placeholder="Area"><input name="phone" placeholder="Phone"><button>Add</button></form>
  ${(await q('SELECT * FROM retailers ORDER BY name')).map(r => `<div class="card"><b>${esc(r.name)}</b> <span class="muted">${esc([r.area, r.phone].filter(Boolean).join(' · '))}</span></div>`).join('')}`);

const products = async () => page('Products', `<h1>Products</h1>
  <form class="card row" method="post" action="/products"><input name="name" placeholder="Product name" required><input name="unit" placeholder="Unit (carton, box)" required><input type="number" min="0" name="price" placeholder="Rate ₹" required><button>Add</button></form>
  ${(await q('SELECT * FROM products ORDER BY name')).map(p => `<div class="card row"><span class="grow">${esc(p.name)} <span class="muted">per ${esc(p.unit)}</span></span><b>${rs(p.price)}</b></div>`).join('')}`);

async function saveOrder(id, f) {
  await tx(async c => {
    const { rows: [o] } = await c.query('SELECT id FROM orders WHERE id=$1 FOR UPDATE', [id]);
    if (!o) return;
    const { rows: items } = await c.query('SELECT id FROM order_items WHERE order_id=$1', [id]);
    for (const { id: item } of items) {
      const qty = int(f.get(`qty_${item}`)), price = int(f.get(`price_${item}`));
      if (qty === 0) await c.query('DELETE FROM order_items WHERE id=$1', [item]);
      else if (qty !== null && price !== null) await c.query('UPDATE order_items SET qty=$1, price=$2 WHERE id=$3', [qty, price, item]);
    }
    const product = int(f.get('new_product'), 1), qty = int(f.get('new_qty'), 1);
    if (product && qty) await c.query('INSERT INTO order_items (order_id, product_id, qty, price) SELECT $1, id, $3, price FROM products WHERE id=$2', [id, product, qty]);
    let status = f.get('action');
    if (status === 'confirmed' && !(await c.query('SELECT 1 FROM order_items WHERE order_id=$1', [id])).rowCount) status = 'save';
    // any edit after the retailer's confirmation asks them to confirm again
    await c.query('UPDATE orders SET note=$1, acknowledged_at=NULL, status=$2 WHERE id=$3',
      [String(f.get('note') ?? '').slice(0, 500), ['confirmed', 'cancelled'].includes(status) ? status : 'draft', id]);
  });
}

// returns { html } or { redirect }, or null for not found
export async function route(method, path, form, baseUrl) {
  let m;
  if (method === 'GET') {
    let html = null;
    if (path === '/') html = await home();
    else if (path === '/orders') html = page('Orders', '<h1>Orders</h1>' + orderCards(await q(`${ORDER_LIST} GROUP BY o.id, r.name ORDER BY o.id DESC LIMIT 100`)));
    else if ((m = path.match(/^\/orders\/(\d{1,9})$/))) html = await orderPage(+m[1], baseUrl);
    else if ((m = path.match(/^\/o\/([0-9a-f]{24})$/))) html = await publicOrder(m[1]);
    else if (path === '/retailers') html = await retailers();
    else if (path === '/products') html = await products();
    return html && { html };
  }
  if (method !== 'POST') return null;
  const text = (k, n = 100) => String(form.get(k) ?? '').trim().slice(0, n);
  if ((m = path.match(/^\/o\/([0-9a-f]{24})$/))) {
    await q(`UPDATE orders SET acknowledged_at=now() WHERE token=$1 AND status='confirmed'`, [m[1]]);
    return { redirect: path };
  }
  if ((m = path.match(/^\/orders\/(\d{1,9})$/))) { await saveOrder(+m[1], form); return { redirect: path }; }
  if ((m = path.match(/^\/followups\/(\d{1,9})$/))) {
    if (validDate(form.get('due_date')))
      await q('UPDATE followups SET due_date=$1, note=$2, done=$3 WHERE id=$4', [form.get('due_date'), text('note', 300), form.get('action') === 'done', +m[1]]);
    return { redirect: '/' };
  }
  if (path === '/retailers') {
    if (text('name')) await q('INSERT INTO retailers (name, area, phone) VALUES ($1,$2,$3)', [text('name'), text('area'), text('phone', 20)]);
    return { redirect: path };
  }
  if (path === '/products') {
    const price = int(form.get('price'));
    if (text('name') && text('unit') && price !== null) await q('INSERT INTO products (name, unit, price) VALUES ($1,$2,$3)', [text('name'), text('unit', 30), price]);
    return { redirect: path };
  }
  return null;
}
