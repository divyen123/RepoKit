import { z } from 'zod';
import { parseMasterKek } from './lib/crypto.js';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().default('127.0.0.1'),
  DATABASE_URL: z.string().trim().regex(/^postgres(?:ql)?:\/\//, 'must start with postgresql://'),
  MASTER_KEK_BASE64: z.string().min(32),
  MASTER_KEK_VERSION: z.coerce.number().int().min(1).default(1),
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  ALLOW_PRIVATE_DB_HOSTS: z.enum(['true', 'false']).default('false'),
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
});

/** Browsers name a website as https://host, so an address pasted with a "/" at the end would never match. */
function toOrigin(text) {
  const address = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  if (!URL.canParse(address)) throw new Error(`ALLOWED_ORIGINS: "${text}" is not a website address.`);
  return new URL(address).origin;
}

export function loadConfig(env = process.env) {
  const { success, data: parsed, error } = envSchema.safeParse(env);
  if (!success) {
    const problems = error.issues.map(({ path, message }) => `  ${path.join('.')}: ${message}`);
    throw new Error(`These server settings need fixing:\n${problems.join('\n')}`);
  }
  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    host: parsed.HOST,
    databaseUrl: parsed.DATABASE_URL,
    masterKek: parseMasterKek(parsed.MASTER_KEK_BASE64),
    masterKekVersion: parsed.MASTER_KEK_VERSION,
    allowedOrigins: parsed.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean).map(toOrigin),
    allowPrivateDbHosts: parsed.ALLOW_PRIVATE_DB_HOSTS === 'true',
    trustProxy: parsed.TRUST_PROXY === 'true',
    sessionTtlMs: parsed.SESSION_TTL_HOURS * 3600 * 1000,
    secureCookies: parsed.NODE_ENV === 'production',
  };
}
