import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';
import { loadConfig } from '../config.js';
import { databaseAddress } from './client.js';

// Creates the tables that are missing. Render runs this before every start (see render.yaml), so each file in
// sql/ must be safe to run again: CREATE TABLE IF NOT EXISTS, never a plain CREATE TABLE.
const folder = new URL('./sql/', import.meta.url);
const files = readdirSync(folder).filter((name) => name.endsWith('.sql')).sort();
let client;
try {
  client = new pg.Client({
    connectionString: databaseAddress(loadConfig().databaseUrl),
    connectionTimeoutMillis: 15_000,
  });
  client.on('error', () => {}); // the query that was running reports it
  await client.connect();
  await client.query('BEGIN'); // all or nothing
  await client.query("SELECT pg_advisory_xact_lock(hashtext('repokit setup'))"); // two servers starting take turns
  for (const file of files) await client.query(readFileSync(new URL(file, folder), 'utf8'));
  await client.query('COMMIT');
  console.log('The database is ready.');
} catch (err) {
  console.error(`The database could not be set up. ${err.message || err.code}`);
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {});
}
