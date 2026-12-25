// A small shop that Growth Lab opens with when no project is loaded. It is read the same way as a real
// project, so its numbers come from the same estimate. Each route shows one habit, good or bad.

const file = (path, content) => ({ path, content: `${content.trim()}\n` });

export const GROWTH_SAMPLE = {
  name: 'Corner Shop',
  files: [
    file('package.json', '{ "name": "corner-shop", "dependencies": { "express": "^5.0.0", "pg": "^8.13.0" } }'),
    file('db/schema.sql', `
CREATE TABLE customers (
  id serial PRIMARY KEY,
  email text NOT NULL UNIQUE,
  name text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE sessions (
  token text PRIMARY KEY,
  customer_id int REFERENCES customers(id)
);

CREATE TABLE products (
  id serial PRIMARY KEY,
  name text NOT NULL,
  category_id int NOT NULL,
  price int NOT NULL
);
CREATE INDEX products_category_price_idx ON products (category_id, price);

CREATE TABLE reviews (
  id serial PRIMARY KEY,
  product_id int REFERENCES products(id),
  stars int,
  body text
);
CREATE INDEX reviews_product_id_idx ON reviews (product_id);

CREATE TABLE orders (
  id serial PRIMARY KEY,
  customer_id int REFERENCES customers(id),
  status text CHECK (status IN ('open', 'paid', 'sent')),
  total int,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE order_items (
  id serial PRIMARY KEY,
  order_id int REFERENCES orders(id),
  product_id int REFERENCES products(id),
  quantity int
);
`),
    file('src/db.js', `
import pg from 'pg';

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
`),
    file('src/auth.js', `
import { pool } from './db.js';

export async function requireCustomer(req, res, next) {
  const { rows } = await pool.query('SELECT customer_id FROM sessions WHERE token = $1', [req.cookies.token]);
  if (!rows[0]) return res.sendStatus(401);
  req.customerId = rows[0].customer_id;
  next();
}
`),
    file('src/routes/products.js', `
import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

router.get('/', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT * FROM products WHERE category_id = $1 ORDER BY price LIMIT 24',
    [req.query.category],
  );
  res.json(rows);
});

router.get('/search', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM products WHERE name ILIKE $1 LIMIT 24', [\`%\${req.query.q}%\`]);
  res.json(rows);
});

router.get('/:id', async (req, res) => {
  const { rows: [product] } = await pool.query('SELECT * FROM products WHERE id = $1', [req.params.id]);
  if (!product) return res.sendStatus(404);
  const { rows: reviews } = await pool.query('SELECT * FROM reviews WHERE product_id = $1', [product.id]);
  res.json({ ...product, reviews });
});

export default router;
`),
    file('src/routes/orders.js', `
import { Router } from 'express';
import { requireCustomer } from '../auth.js';
import { pool } from '../db.js';

const router = Router();
router.use(requireCustomer);

router.get('/', async (req, res) => {
  const { rows: orders } = await pool.query(
    'SELECT * FROM orders WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 20',
    [req.customerId],
  );
  for (const order of orders) {
    const { rows } = await pool.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
    order.items = rows;
  }
  res.json(orders);
});

router.post('/', async (req, res) => {
  const { rows: [order] } = await pool.query(
    "INSERT INTO orders (customer_id, status) VALUES ($1, 'open') RETURNING *",
    [req.customerId],
  );
  await pool.query(
    'INSERT INTO order_items (order_id, product_id, quantity) SELECT $1, unnest($2::int[]), 1',
    [order.id, req.body.productIds],
  );
  res.status(201).json(order);
});

export default router;
`),
    file('src/routes/admin.js', `
import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

router.get('/customers', async (req, res) => {
  const { rows } = await pool.query('SELECT id, name, email FROM customers ORDER BY name');
  res.json(rows);
});

router.get('/orders', async (req, res) => {
  const page = Number(req.query.page) || 1;
  const { rows } = await pool.query('SELECT * FROM orders ORDER BY id DESC LIMIT 100 OFFSET $1', [(page - 1) * 100]);
  res.json(rows);
});

router.delete('/customers/:id', async (req, res) => {
  await pool.query('DELETE FROM customers WHERE id = $1', [req.params.id]);
  res.sendStatus(204);
});

export default router;
`),
    file('src/server.js', `
import express from 'express';
import admin from './routes/admin.js';
import orders from './routes/orders.js';
import products from './routes/products.js';

const app = express();
app.use(express.json());
app.use('/api/products', products);
app.use('/api/orders', orders);
app.use('/api/admin', admin);
app.listen(3000);
`),
    file('web/src/pages/ShopPage.jsx', `
import { useEffect, useState } from 'react';

export function ShopPage({ category }) {
  const [products, setProducts] = useState([]);
  useEffect(() => { fetch(\`/api/products?category=\${category}\`).then((res) => res.json()).then(setProducts); }, [category]);
  const search = (q) => fetch(\`/api/products/search?q=\${q}\`).then((res) => res.json()).then(setProducts);
  return <main><input onChange={(e) => search(e.target.value)} />{products.map((product) => <a key={product.id} href={'/product/' + product.id}>{product.name}</a>)}</main>;
}
`),
    file('web/src/pages/OrdersPage.jsx', `
import { useEffect, useState } from 'react';

export function OrdersPage() {
  const [orders, setOrders] = useState([]);
  useEffect(() => { fetch('/api/orders').then((res) => res.json()).then(setOrders); }, []);
  return <ul>{orders.map((order) => <li key={order.id}>{order.items.length} items</li>)}</ul>;
}
`),
    file('web/src/pages/CustomersPage.jsx', `
import { useEffect, useState } from 'react';

export function CustomersPage() {
  const [customers, setCustomers] = useState([]);
  useEffect(() => { fetch('/api/admin/customers').then((res) => res.json()).then(setCustomers); }, []);
  const remove = (id) => fetch(\`/api/admin/customers/\${id}\`, { method: 'DELETE' });
  return <ul>{customers.map((customer) => <li key={customer.id} onClick={() => remove(customer.id)}>{customer.name}</li>)}</ul>;
}
`),
  ],
};
