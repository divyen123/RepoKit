// A small online shop for Outage Lab, shown while no project is open. Its screens and routes handle failures in
// different ways, some of them badly on purpose.

const SOURCES = {
  'package.json': `{
  "name": "corner-shop",
  "dependencies": { "express": "^5.1.0", "openai": "^6.0.0", "pg": "^8.13.0", "react": "^19.0.0", "redis": "^5.0.0", "resend": "^6.0.0", "stripe": "^19.0.0" }
}`,
  'server/index.js': `import express from 'express';
import account from './routes/account.js';
import orders from './routes/orders.js';
import products from './routes/products.js';
import reviews from './routes/reviews.js';

const app = express();
app.use(express.json());
app.use('/api/products', products);
app.use('/api/reviews', reviews);
app.use('/api/orders', orders);
app.use('/api/account', account);
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.listen(3000);
`,
  'server/db.js': `import pg from 'pg';

export const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
`,
  'server/cache.js': `import { createClient } from 'redis';

export const cache = createClient({ url: process.env.REDIS_URL });
`,
  'server/routes/products.js': `import { Router } from 'express';
import { cache } from '../cache.js';
import { db } from '../db.js';

const router = Router();

// The cache makes the list faster, but the shop also works without it.
async function readCache(key) {
  try {
    return JSON.parse(await cache.get(key));
  } catch {
    return null;
  }
}

router.get('/', async (req, res) => {
  const saved = await readCache('products');
  if (saved) return res.json(saved);
  const { rows } = await db.query('SELECT id, name, price FROM products ORDER BY name');
  res.json(rows);
});

router.get('/:id', async (req, res) => {
  const { rows } = await db.query('SELECT * FROM products WHERE id = $1', [req.params.id]);
  res.json(rows[0]);
});

export default router;
`,
  'server/routes/orders.js': `import { Router } from 'express';
import { Resend } from 'resend';
import Stripe from 'stripe';
import { db } from '../db.js';

const router = Router();
const mail = new Resend(process.env.RESEND_API_KEY);
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

router.get('/', async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM orders WHERE customer_id = $1', [req.query.customer]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.json([]);
  }
});

router.post('/', async (req, res) => {
  try {
    const payment = await stripe.paymentIntents.create({ amount: req.body.total, currency: 'eur' });
    await db.query('INSERT INTO orders (customer_id, payment_id) VALUES ($1, $2)', [req.body.customer, payment.id]);
  } catch {
    return res.status(502).json({ error: 'We could not place your order. Please contact us before you try again.' });
  }
  try {
    await mail.emails.send({ from: 'shop@example.com', to: req.body.email, subject: 'Your order', text: 'Thank you!' });
  } catch (err) {
    console.error('Receipt not sent', err);
  }
  res.status(201).json({ placed: true });
});

export default router;
`,
  'server/routes/reviews.js': `import { Router } from 'express';
import OpenAI from 'openai';
import { db } from '../db.js';

const router = Router();
const openai = new OpenAI();

router.get('/:productId', async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM reviews WHERE product_id = $1', [req.params.productId]);
    res.json(rows);
  } catch (err) {
    res.json({ error: err.message });
  }
});

router.post('/:productId/summary', async (req, res) => {
  const answer = await openai.responses.create({ model: 'gpt-5-mini', input: req.body.reviews.join(' ') });
  res.json({ summary: answer.output_text });
});

export default router;
`,
  'server/routes/account.js': `import { Router } from 'express';
import { db } from '../db.js';

const router = Router();

router.get('/', async (req, res) => {
  const { rows } = await db.query('SELECT name, email FROM customers WHERE id = $1', [req.query.id]);
  res.json(rows[0]);
});

router.put('/', async (req, res) => {
  await db.query('UPDATE customers SET name = $1 WHERE id = $2', [req.body.name, req.body.id]);
  res.json({ saved: true });
});

export default router;
`,
  'src/api.js': `export async function request(path, options) {
  const res = await fetch(\`/api\${path}\`, options);
  if (!res.ok) throw new Error('The shop is not reachable right now.');
  return res.json();
}

export const send = (method, path, body) =>
  request(path, { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
`,
  'src/pages/Products.jsx': `import { useEffect, useState } from 'react';
import { request } from '../api.js';

export default function Products() {
  const [products, setProducts] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    request('/products').then(setProducts).catch((err) => setError(err.message));
  }, []);

  if (error) return <p role="alert">{error}</p>;
  return <ul>{products.map((product) => <li key={product.id}>{product.name}</li>)}</ul>;
}
`,
  'src/pages/Orders.jsx': `import { useEffect, useState } from 'react';
import { request } from '../api.js';

export default function Orders({ customer }) {
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    request(\`/orders?customer=\${customer}\`).then(setOrders).catch((err) => setError(err.message));
  }, [customer]);

  if (error) return <p role="alert">{error}</p>;
  if (!orders.length) return <p>You have no orders yet.</p>;
  return <ul>{orders.map((order) => <li key={order.id}>{order.created_at}</li>)}</ul>;
}
`,
  'src/pages/Checkout.jsx': `import { useState } from 'react';
import { send } from '../api.js';

export default function Checkout({ cart, customer }) {
  const [message, setMessage] = useState('');

  async function placeOrder() {
    try {
      await send('POST', '/orders', { ...cart, customer });
      setMessage('Thank you! Your receipt is on its way.');
    } catch (err) {
      setMessage(\`\${err.message} Please try again.\`);
    }
  }

  return (
    <section>
      <button type="button" onClick={placeOrder}>Pay now</button>
      <p role="status">{message}</p>
    </section>
  );
}
`,
  'src/pages/Account.jsx': `import { useEffect, useState } from 'react';
import { request, send } from '../api.js';

export default function Account({ id }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    request(\`/account?id=\${id}\`).then((account) => setName(account.name)).catch(() => setError('Your details could not be loaded.'));
  }, [id]);

  function save() {
    send('PUT', '/account', { id, name });
    window.scrollTo(0, 0);
  }

  return (
    <form action={save}>
      <input value={name} onChange={(event) => setName(event.target.value)} />
      <button type="submit">Save</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
`,
  'src/components/Reviews.jsx': `import { useEffect, useState } from 'react';

export default function Reviews({ productId }) {
  const [reviews, setReviews] = useState([]);

  useEffect(() => {
    async function load() {
      const res = await fetch(\`/api/reviews/\${productId}\`);
      const data = await res.json();
      setReviews(Array.isArray(data) ? data : []);
    }
    load();
  }, [productId]);

  return <section>{reviews.map((review) => <p key={review.id}>{review.text}</p>)}</section>;
}
`,
  'src/components/ReviewSummary.jsx': `import { useState } from 'react';
import { send } from '../api.js';

export default function ReviewSummary({ productId, reviews }) {
  const [summary, setSummary] = useState('');

  async function summarize() {
    try {
      const answer = await send('POST', \`/reviews/\${productId}/summary\`, { reviews });
      setSummary(answer.summary);
    } catch (err) {
      console.error(err);
    }
  }

  return (
    <aside>
      <button type="button" onClick={summarize}>Summarize the reviews</button>
      <p>{summary}</p>
    </aside>
  );
}
`,
};

export const EXAMPLE_NAME = 'corner-shop';
export const EXAMPLE_FILES = Object.fromEntries(Object.entries(SOURCES).map(([path, content]) => [path, { path, content }]));
/** What `useTraceAnalysis` needs to know about a project: which files to read. */
export const EXAMPLE_ANALYSIS = { files: Object.values(EXAMPLE_FILES) };
