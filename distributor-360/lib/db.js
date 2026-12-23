import pg from 'pg';

pg.types.setTypeParser(1082, v => v); // keep dates as YYYY-MM-DD text

let pool, ready;

export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const SCHEMA = `
CREATE TABLE IF NOT EXISTS retailers (id SERIAL PRIMARY KEY, name TEXT NOT NULL, area TEXT DEFAULT '', phone TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS products (id SERIAL PRIMARY KEY, name TEXT NOT NULL, unit TEXT NOT NULL, price INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY, token TEXT NOT NULL UNIQUE, retailer_id INTEGER NOT NULL REFERENCES retailers(id),
  salesman TEXT DEFAULT '', note TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'draft',
  acknowledged_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id), qty INTEGER NOT NULL, price INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS followups (
  id SERIAL PRIMARY KEY, retailer_id INTEGER NOT NULL REFERENCES retailers(id), order_id INTEGER REFERENCES orders(id),
  kind TEXT NOT NULL, due_date DATE NOT NULL, amount INTEGER, note TEXT DEFAULT '', done BOOLEAN NOT NULL DEFAULT false);
`;

async function init() {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(360)');
    await c.query(SCHEMA);
    const { rows } = await c.query('SELECT count(*)::int AS n FROM retailers');
    if (!rows[0].n) {
      await c.query(`INSERT INTO retailers (name, area) VALUES
        ('Sharma Store','Salt Lake'),('Gupta Kirana','Howrah'),('Das General Stores','Gariahat'),
        ('New Bengal Mart','Behala'),('Agarwal Traders','Burrabazar')`);
      await c.query(`INSERT INTO products (name, unit, price) VALUES
        ('Biscuits','carton',720),('Mango Juice','carton',540),('Namkeen','carton',960),
        ('Soap','box',1100),('Tea 250g','box',1450),('Cooking Oil 1L','carton',1680)`);
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

export async function db() {
  if (!pool) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    pool = new pg.Pool({ connectionString: url, max: 3 });
  }
  ready ??= init().catch(e => { ready = undefined; throw e; });
  await ready;
  return pool;
}

export const q = async (sql, args) => (await (await db()).query(sql, args)).rows;

export async function tx(fn) {
  const c = await (await db()).connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
