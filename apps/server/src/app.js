import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import Fastify from 'fastify';
import { registerCoreRoutes } from './routes/coreRoutes.js';

/** What to log when a request fails. Database errors quote the values they were given, such as prompts. */
export function describeFailure(err) {
  const cause = err.cause ?? err;
  if (err.query === undefined && !cause.severity) return { err };
  return {
    query: err.query, // has $1 in place of each value
    reason: cause.severity ? `PostgreSQL error ${cause.code}` : cause.message || cause.code,
    table: cause.table,
    constraint: cause.constraint,
  };
}

export async function buildServer({ db, config, routeRegistrars = [] }) {
  const app = Fastify({
    logger: {
      level: config.nodeEnv === 'test' ? 'silent' : 'info',
      // Never log authorization headers, cookies, secret bodies, or LLM prompts
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    },
    bodyLimit: 1024 * 1024, // 1 MB JSON body cap
    // Behind a proxy, the visitor's address is in a header. Someone who skips the website can make that header
    // up, so it is only for the audit log: never decide access by it.
    trustProxy: config.trustProxy,
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cookie);
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || config.allowedOrigins.includes(origin)) cb(null, true);
      else cb(null, false);
    },
    credentials: true,
  });

  // CSRF origin defense for cookie-authenticated state-changing requests
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store'); // answers are personal, so nothing on the way may keep a copy
    if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') return;
    if (request.headers.authorization) return; // PAT bearer CLI calls are not cookie CSRF vectors
    const origin = request.headers.origin;
    if (origin && !config.allowedOrigins.includes(origin)) {
      return reply.code(403).send({ error: `This website (${origin}) is not in the server's ALLOWED_ORIGINS setting.` });
    }
  });

  app.setErrorHandler((err, request, reply) => {
    if (err.statusCode < 500) return reply.code(err.statusCode).send(err);
    request.log.error(describeFailure(err), 'Request failed.');
    return reply.code(500).send({ error: 'Something went wrong on the server. Try again.' });
  });

  await registerCoreRoutes(app, { db, config });
  for (const register of routeRegistrars) {
    await register(app, { db, config });
  }

  return app;
}
