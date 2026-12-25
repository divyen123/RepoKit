// What an app can depend on, by npm package or by web address.

const database = (name, makes, more) => ({ kind: 'database', name, makes, ...more });
const service = (name, makes = /^(?:default|[A-Z]\w*|create\w*)$/, more = {}) => ({ kind: 'service', name, makes, ...more });
const NONE = /^$/, CACHE = { cache: true };

/**
 * `makes`: the exports that make a client. `direct`: the import is a client itself. `calls`: imported functions that go
 * over the network. `shared`: all clients lead to the same place. `hands`: a failure comes back as `{ error }`.
 * `cache`: an app can often do without it.
 */
const PACKAGES = {
  pg: database('PostgreSQL', /^(?:Pool|Client)$/),
  postgres: database('PostgreSQL', /^default$/),
  '@neondatabase/serverless': database('PostgreSQL', /^(?:neon|Pool|Client)$/),
  '@vercel/postgres': database('PostgreSQL', /^create(?:Pool|Client)$/, { direct: true, shared: true }),
  mysql: database('MySQL', /^create(?:Pool|Connection)$/),
  mysql2: database('MySQL', /^create(?:Pool|Connection)$/),
  'better-sqlite3': database('SQLite', /^default$/, { sync: true }),
  sqlite3: database('SQLite', /^Database$/),
  sqlite: database('SQLite', /^open$/),
  '@libsql/client': database('SQLite', /^createClient$/),
  mongodb: database('MongoDB', /^MongoClient$/),
  mongoose: database('MongoDB', /^(?:model|createConnection)$/, { direct: true, shared: true }),
  redis: database('Redis', /^createC(?:lient|luster)$/, CACHE),
  ioredis: database('Redis', /^(?:default|Redis|Cluster)$/, CACHE),
  '@upstash/redis': database('Redis', /^(?:Redis|fromEnv)$/, CACHE),
  '@vercel/kv': database('Redis', /^createClient$/, { direct: true, ...CACHE }),
  '@prisma/client': database('', /^PrismaClient$/, { shared: true }),
  'drizzle-orm': database('', /^drizzle$/),
  knex: database('', /^(?:default|knex)$/),
  kysely: database('', /^Kysely$/),
  sequelize: database('', /^(?:default|Sequelize)$/),
  typeorm: database('', /^(?:DataSource|createConnection|getRepository|getConnection)$/),
  '@supabase/supabase-js': database('Supabase', /^createClient$/, { hands: true, shared: true }),
  '@supabase/ssr': database('Supabase', /^create\w+Client$/, { hands: true, shared: true }),
  firebase: database('Firebase', NONE, { shared: true, calls: /^(?:(?:get|add|set|update|delete)Docs?|getDocs?From\w+|onSnapshot|runTransaction|getCountFromServer|get|push|set|update|remove|onValue|signIn\w+|createUser\w+|signOut|uploadBytes\w*|getDownloadURL|httpsCallable)$/ }),
  'firebase-admin': database('Firebase', /^get\w+$/, { direct: true, shared: true }),
  openai: service('OpenAI'),
  '@anthropic-ai/sdk': service('Anthropic'),
  '@google/generative-ai': service('Google Gemini'),
  '@google/genai': service('Google Gemini'),
  'groq-sdk': service('Groq'),
  '@mistralai/mistralai': service('Mistral'),
  'cohere-ai': service('Cohere'),
  replicate: service('Replicate'),
  ai: service('AI provider', NONE, { calls: /^(?:generate(?:Text|Object|Image)|stream(?:Text|Object)|embed(?:Many)?)$/ }),
  stripe: service('Stripe'),
  resend: service('Resend'),
  '@sendgrid/mail': service('SendGrid', NONE, { direct: true }),
  nodemailer: service('Email', /^createTransport$/),
  twilio: service('Twilio'),
  'aws-sdk': service('AWS'),
  cloudinary: service('Cloudinary', NONE, { direct: true }),
  algoliasearch: service('Algolia', /^(?:default|algoliasearch)$/),
  '@slack/web-api': service('Slack'),
  octokit: service('GitHub'),
  '@octokit/rest': service('GitHub'),
  pusher: service('Pusher'),
};

export function packageInfo(name) {
  if (name.startsWith('@aws-sdk/')) return service('AWS', /Client$|^[A-Z][A-Z\d]+$/);
  return Object.hasOwn(PACKAGES, name) ? PACKAGES[name] : null;
}

/** Libraries for web requests. True when an error reply is thrown, false when the caller has to check it. */
const HTTP = { axios: true, ky: true, got: true, ofetch: true, superagent: true, wretch: true, redaxios: true,
  'node-fetch': false, undici: false, 'cross-fetch': false, 'isomorphic-fetch': false, 'isomorphic-unfetch': false };
export const httpPackage = (name) => (Object.hasOwn(HTTP, name) ? { throws: HTTP[name] } : null);

/** Client methods that only set something up, and those that hand out another client. */
export const SETUP = /^(?:on|once|off|end|close|release|destroy|quit|disconnect|\$disconnect|\$on|use|plugin|escape|escapeId|format|raw|ref|constructEvent|then|catch|finally|emit|removeListener|addListener|Schema|index|virtual|pre|post|methods|sync|hasMany|belongsTo|hasOne|belongsToMany)$/;
export const FACTORY = /^(?:define|model|collection|db|getRepository|getCustomRepository|\$extends|extend|useDb|withSchema|promise|duplicate)$/;
export const GIVES_CLIENT = /^(?:connect|getConnection|reserve|connection)$/;

const HOSTS = [[/openai\.com$/, 'OpenAI'], [/anthropic\.com$/, 'Anthropic'], [/generativelanguage\.googleapis\.com$/, 'Google Gemini'],
  [/groq\.com$/, 'Groq'], [/openrouter\.ai$/, 'OpenRouter'], [/stripe\.com$/, 'Stripe'], [/github\.com$/, 'GitHub'], [/slack\.com$/, 'Slack'],
  [/resend\.com$/, 'Resend'], [/sendgrid\.com$/, 'SendGrid'], [/twilio\.com$/, 'Twilio'], [/supabase\.co$/, 'Supabase'], [/googleapis\.com$/, 'Google']];
export const knownHost = (host) => HOSTS.find(([pattern]) => pattern.test(host))?.[1] || '';
export const isLocalHost = (host) => /^(?:localhost|127\.|0\.0\.0\.0|\[::1\])/.test(host);

/** Which database a tool such as Prisma or Drizzle talks to, from its settings. */
export function databaseName(text) {
  if (/postgres|["'`/]pg["'`/]|neon|cockroach/i.test(text)) return 'PostgreSQL';
  if (/mysql|planetscale|mariadb/i.test(text)) return 'MySQL';
  if (/sqlite|libsql|turso/i.test(text)) return 'SQLite';
  if (/mongo/i.test(text)) return 'MongoDB';
  return /sqlserver|mssql/i.test(text) ? 'SQL Server' : '';
}
