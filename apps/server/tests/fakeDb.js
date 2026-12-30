import { PgDialect } from 'drizzle-orm/pg-core';
import { auditLogs, projectMemberships, sessions } from '../src/db/schema.js';

const shortWait = () => new Promise((resolve) => setTimeout(resolve, 1));

/** Whether a row passes a filter made of eq, gt and isNull. A column that the test's row leaves out always passes. */
function passes(row, table, filter) {
  if (!filter) return true;
  const { sql, params } = new PgDialect().sqlToQuery(filter);
  return [...sql.matchAll(/"(\w+)" (?:(=|>) \$(\d+)|is null)/g)].every(([, column, sign, number]) => {
    const value = row[Object.keys(table).find((key) => table[key].name === column)];
    if (value === undefined) return true;
    if (!sign) return value === null;
    const wanted = params[number - 1];
    return sign === '=' ? value === wanted : value > new Date(wanted);
  });
}

/** Collects a chained Drizzle call such as `.from(t).where(x).limit(1)`, then runs it when awaited. */
function chain(run) {
  const calls = {};
  const proxy = new Proxy({}, {
    get(_, method) {
      if (method === 'then') return (resolve, reject) => run(calls).then(resolve, reject);
      return (...args) => {
        calls[method] = args;
        return proxy;
      };
    },
  });
  return proxy;
}

/**
 * In-memory stand-in for the Drizzle client. `tables` maps schema tables to rows.
 * Queries take a moment and row locks really wait, so code that skips a lock fails as it would on PostgreSQL.
 */
export function createFakeDb({ user, project, tables = [] } = {}) {
  const stored = new Map([[sessions, user ? [user] : []], [auditLogs, []], ...tables]);
  const rows = (table) => {
    if (!stored.has(table)) stored.set(table, []);
    return stored.get(table);
  };
  let lockQueue = Promise.resolve();

  function client(takeLock) {
    return {
      select: () => chain(async ({ from: [table], innerJoin, where: [filter] = [], orderBy, limit, for: lock }) => {
        if (lock) await takeLock();
        await shortWait();
        const found = rows(table).filter((row) => passes(row, table, filter));
        if (table === projectMemberships && innerJoin) return found.map(({ role }) => ({ role, project }));
        return orderBy && limit?.[0] === 1 ? found.slice(-1) : found;
      }),
      insert: (table) => chain(async ({ values: [row], onConflictDoUpdate }) => {
        await shortWait();
        const existing = onConflictDoUpdate && table === projectMemberships
          && rows(table).find((m) => m.userId === row.userId);
        if (existing) Object.assign(existing, onConflictDoUpdate[0].set);
        else rows(table).push({ ...row });
        return [row];
      }),
      update: (table) => chain(async ({ set: [changes], where: [filter] = [] }) => {
        await shortWait();
        return rows(table).filter((row) => passes(row, table, filter)).map((row) => Object.assign(row, changes));
      }),
      delete: (table) => chain(async ({ where: [filter] }) => {
        stored.set(table, rows(table).filter((row) => !passes(row, table, filter)));
      }),
    };
  }

  async function transaction(run) {
    let release = null;
    const tx = client(async () => {
      if (release) return; // this transaction already holds the lock
      const previous = lockQueue;
      lockQueue = new Promise((resolve) => { release = resolve; });
      await previous;
    });
    tx.transaction = (inner) => inner(tx);
    try {
      return await run(tx);
    } finally {
      release?.();
    }
  }

  return { ...client(async () => {}), transaction, rows };
}
