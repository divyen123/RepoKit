// A small bicycle workshop for Migration Rehearsal, shown while no project is open. Some of its screens were
// not updated when the tables changed, on purpose.

const SOURCES = {
  'db/migrations/0001_start.sql': `-- Who brings which bike, and what is wrong with it.
CREATE TABLE customers (
  id serial PRIMARY KEY,
  name text NOT NULL,
  phone text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bikes (
  id serial PRIMARY KEY,
  customer_id integer NOT NULL REFERENCES customers (id),
  brand text NOT NULL,
  frame_color text
);

CREATE TABLE repairs (
  id serial PRIMARY KEY,
  bike_id integer NOT NULL REFERENCES bikes (id),
  problem text NOT NULL,
  status text NOT NULL DEFAULT 'waiting',
  created_at timestamptz NOT NULL DEFAULT now()
);
`,
  'db/migrations/0002_parts.sql': `CREATE TABLE parts (
  id serial PRIMARY KEY,
  label text NOT NULL,
  price numeric(8, 2) NOT NULL,
  in_stock integer NOT NULL DEFAULT 0
);

CREATE TABLE repair_parts (
  repair_id integer REFERENCES repairs (id),
  part_id integer REFERENCES parts (id),
  amount integer NOT NULL DEFAULT 1,
  PRIMARY KEY (repair_id, part_id)
);
`,
  'db/migrations/0003_invoices.sql': `CREATE TABLE invoices (
  id serial PRIMARY KEY,
  repair_id integer NOT NULL REFERENCES repairs (id),
  amount_due numeric(8, 2) NOT NULL,
  paid_at timestamptz
);

-- Invoices go out by email.
ALTER TABLE customers ADD COLUMN email text;
`,
  'db/migrations/0004_mechanics.sql': `CREATE TABLE mechanics (
  id serial PRIMARY KEY,
  first_name text NOT NULL
);

ALTER TABLE repairs ADD COLUMN mechanic_id integer REFERENCES mechanics (id);
`,
  'db/migrations/0005_full_name.sql': `-- Some customers typed a nickname here, so the column gets a clearer name.
ALTER TABLE customers RENAME COLUMN name TO full_name;
`,
  'db/migrations/0006_prices_in_cents.sql': `ALTER TABLE parts ADD COLUMN price_cents integer;
UPDATE parts SET price_cents = round(price * 100);
ALTER TABLE parts ALTER COLUMN price_cents SET NOT NULL;
ALTER TABLE parts DROP COLUMN price;

ALTER TABLE invoices ALTER COLUMN amount_due TYPE integer USING round(amount_due * 100);
ALTER TABLE invoices RENAME COLUMN amount_due TO amount_cents;
`,
  'db/migrations/0007_drop_colors.sql': `-- Nobody seems to use it.
ALTER TABLE bikes DROP COLUMN frame_color;
`,
  'db/migrations/0007_drop_colors.down.sql': `ALTER TABLE bikes ADD COLUMN frame_color text;`,
  'db/migrations/0008_bring_back_colors.sql': `-- The front desk does use it.
ALTER TABLE bikes ADD COLUMN frame_color text;
`,
  'db/migrations/0009_jobs.sql': `-- Not every job is a repair.
ALTER TABLE repairs RENAME TO jobs;
ALTER TABLE repair_parts RENAME TO job_parts;
ALTER TABLE job_parts RENAME COLUMN repair_id TO job_id;
`,
  'server/index.js': `import express from 'express';
import customers from './routes/customers.js';
import workshop from './routes/workshop.js';

const app = express();
app.use(express.json());
app.use('/api/customers', customers);
app.use('/api/workshop', workshop);
app.listen(3000);
`,
  'server/db.js': `import pg from 'pg';

export const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
`,
  'server/routes/customers.js': `import { Router } from 'express';
import { db } from '../db.js';

const router = Router();

router.get('/', async (req, res) => {
  const { rows } = await db.query('SELECT id, name, phone FROM customers ORDER BY name');
  res.json(rows);
});

router.get('/:id', async (req, res) => {
  const { rows } = await db.query('SELECT id, full_name, phone, email FROM customers WHERE id = $1', [req.params.id]);
  res.json(rows[0]);
});

router.get('/:id/invoices', async (req, res) => {
  const { rows } = await db.query(
    \`SELECT invoices.id, invoices.amount_due, invoices.paid_at
       FROM invoices
       JOIN jobs ON jobs.id = invoices.repair_id
       JOIN bikes ON bikes.id = jobs.bike_id
      WHERE bikes.customer_id = $1\`,
    [req.params.id],
  );
  res.json(rows);
});

export default router;
`,
  'server/routes/workshop.js': `import { Router } from 'express';
import { db } from '../db.js';

const router = Router();

router.get('/bikes', async (req, res) => {
  const { rows } = await db.query('SELECT id, brand, frame_color FROM bikes ORDER BY brand');
  res.json(rows);
});

router.get('/jobs', async (req, res) => {
  const { rows } = await db.query(
    \`SELECT jobs.id, jobs.problem, jobs.status, bikes.brand
       FROM jobs
       JOIN bikes ON bikes.id = jobs.bike_id
      ORDER BY jobs.created_at\`,
  );
  res.json(rows);
});

router.post('/drop-off', async (req, res) => {
  const { bikeId, problem } = req.body;
  const { rows } = await db.query('INSERT INTO repairs (bike_id, problem) VALUES ($1, $2) RETURNING id', [bikeId, problem]);
  res.status(201).json(rows[0]);
});

router.get('/parts', async (req, res) => {
  const { rows } = await db.query('SELECT * FROM parts ORDER BY label');
  res.json(rows);
});

router.get('/mechanics', async (req, res) => {
  const { rows } = await db.query('SELECT id, first_name FROM mechanics ORDER BY first_name');
  res.json(rows);
});

export default router;
`,
  'web/hooks/useApi.js': `import { useEffect, useState } from 'react';

export function useApi(url) {
  const [data, setData] = useState(null);
  useEffect(() => {
    fetch(url).then((response) => response.json()).then(setData);
  }, [url]);
  return data;
}
`,
  'web/pages/CustomerList.jsx': `import { useApi } from '../hooks/useApi.js';

export default function CustomerList() {
  const customers = useApi('/api/customers');
  if (!customers) return <p>Loading customers…</p>;
  return (
    <ul>
      {customers.map((customer) => (
        <li key={customer.id}>
          <a href={\`/customers/\${customer.id}\`}>{customer.name}</a> {customer.phone}
        </li>
      ))}
    </ul>
  );
}
`,
  'web/pages/CustomerPage.jsx': `import { useApi } from '../hooks/useApi.js';

export default function CustomerPage({ id }) {
  const customer = useApi(\`/api/customers/\${id}\`);
  if (!customer) return <p>Loading…</p>;
  return (
    <article>
      <h1>{customer.full_name}</h1>
      <p>{customer.phone}</p>
      <p>{customer.email || 'No email address yet'}</p>
    </article>
  );
}
`,
  'web/pages/InvoiceList.jsx': `import { useApi } from '../hooks/useApi.js';

export default function InvoiceList({ customerId }) {
  const invoices = useApi(\`/api/customers/\${customerId}/invoices\`);
  if (!invoices) return <p>Loading invoices…</p>;
  return (
    <ul>
      {invoices.map((invoice) => (
        <li key={invoice.id}>
          € {invoice.amount_due} {invoice.paid_at ? 'paid' : 'open'}
        </li>
      ))}
    </ul>
  );
}
`,
  'web/pages/FrontDesk.jsx': `import { useApi } from '../hooks/useApi.js';

export default function FrontDesk() {
  const bikes = useApi('/api/workshop/bikes');
  if (!bikes) return <p>Loading bikes…</p>;
  return (
    <ul>
      {bikes.map((bike) => (
        <li key={bike.id}>
          {bike.brand}, {bike.frame_color}
        </li>
      ))}
    </ul>
  );
}
`,
  'web/pages/DropOff.jsx': `import { useState } from 'react';

export default function DropOff({ bikeId }) {
  const [problem, setProblem] = useState('');
  async function save(event) {
    event.preventDefault();
    await fetch('/api/workshop/drop-off', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bikeId, problem }),
    });
  }
  return (
    <form onSubmit={save}>
      <textarea value={problem} onChange={(event) => setProblem(event.target.value)} />
      <button>Leave the bike here</button>
    </form>
  );
}
`,
  'web/pages/JobBoard.jsx': `import { useApi } from '../hooks/useApi.js';

export default function JobBoard() {
  const jobs = useApi('/api/workshop/jobs');
  if (!jobs) return <p>Loading jobs…</p>;
  return (
    <ol>
      {jobs.map((job) => (
        <li key={job.id}>
          {job.brand}: {job.problem} ({job.status})
        </li>
      ))}
    </ol>
  );
}
`,
  'web/pages/PriceList.jsx': `import { useApi } from '../hooks/useApi.js';

export default function PriceList() {
  const parts = useApi('/api/workshop/parts');
  if (!parts) return <p>Loading parts…</p>;
  return (
    <table>
      <tbody>
        {parts.map((part) => (
          <tr key={part.id}>
            <td>{part.label}</td>
            <td>€ {part.price}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
`,
  'web/pages/Mechanics.jsx': `import { useApi } from '../hooks/useApi.js';

export default function Mechanics() {
  const mechanics = useApi('/api/workshop/mechanics');
  if (!mechanics) return <p>Loading the team…</p>;
  return <p>{mechanics.map((mechanic) => mechanic.first_name).join(', ')}</p>;
}
`,
};

export const EXAMPLE_NAME = 'bike-workshop';
export const EXAMPLE_FILES = Object.fromEntries(Object.entries(SOURCES).map(([path, content]) => [path, { path, content }]));
