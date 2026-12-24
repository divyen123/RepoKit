import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

/** `pg` treats these modes as verify-full, but first prints a security warning. Neon's addresses use "require". */
export function databaseAddress(url) {
  return url.replace(/([?&]sslmode=)(?:prefer|require|verify-ca)(?=&|$)/, '$1verify-full');
}

export function createDbClient(databaseUrl) {
  const pool = new pg.Pool({
    connectionString: databaseAddress(databaseUrl),
    max: 10,
    idleTimeoutMillis: 30_000,
  });
  // A hosted database closes idle connections when it goes to sleep. Without a listener, that stops the server.
  pool.on('error', (err) => {
    console.warn(`An idle database connection was closed (${err.code || err.message}). The next request opens a new one.`);
  });
  const db = drizzle(pool, { schema });
  return { pool, db };
}
