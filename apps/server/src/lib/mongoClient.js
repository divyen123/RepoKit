import { Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';
import { MongoClient } from 'mongodb';
import { ConnectionString } from 'mongodb-connection-string-url';
import { isPrivateAddress, lookupPublic } from './ssrf.js';

// Only these errors may be shown. Driver and URI parser messages can contain credentials or data.
export class MongoProblem extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const invalid = () => new MongoProblem('Check the MongoDB URI and percent-encode special characters in the credentials.');
const validDb = (name) => name && !/[\s\0/\\."$*<>:|?]/.test(name) && Buffer.byteLength(name) < 64;

function seed(raw, allowPrivate) {
  const match = /^([a-z0-9.-]+|\[[a-f0-9:.]+\])(?::(\d{1,5}))?$/i.exec(raw);
  if (!match) throw invalid();
  // Canonicalize numeric IPv4 spellings before checking the address and handing it to the driver.
  const host = new URL('http://' + match[1]).hostname.toLowerCase().replace(/\.$/, '');
  const address = host.replace(/^\[|\]$/g, '');
  const port = Number(match[2] || 27017);
  if (!address || !port || port > 65535 || host.endsWith('.sock') || host.includes('..')) throw invalid();
  const internal = isIP(address) ? isPrivateAddress(address) : /(^|\.)(localhost|internal|local)$/.test(address);
  if (internal && !allowPrivate) throw new MongoProblem('Private database hosts are blocked by this server.', 403);
  return { host, port, internal };
}

function parseSpec({ connectionUrl, database }, allowPrivate) {
  const uri = new ConnectionString(connectionUrl);
  if (uri.hash || /[\r\n\0]/.test(connectionUrl) || uri.hosts.length > 8) throw invalid();
  const path = decodeURIComponent(uri.pathname.slice(1));
  const dbName = database || path;
  if (!validDb(dbName) || ['admin', 'config', 'local'].includes(dbName) || (database && path && database !== path)) {
    throw new MongoProblem('Specify one application database, either in the URI or in Database name.');
  }
  // Build fresh driver options. Never forward arbitrary file, proxy, TLS or authentication settings.
  const allowed = ['authsource', 'replicaset', 'tls', 'ssl', 'authmechanism', 'appname', 'retrywrites', 'w', 'directconnection'];
  const options = new Map();
  for (let [key, value] of uri.searchParams) {
    key = key.toLowerCase();
    if (key === 'ssl') key = 'tls';
    if (!allowed.includes(key) || options.has(key)) throw new MongoProblem('Remove unsupported or repeated URI options. See DB Schema in the README.');
    options.set(key, value);
  }
  const authSource = options.get('authsource') ?? (uri.isSRV ? 'admin' : dbName);
  const authMechanism = options.get('authmechanism');
  if (!validDb(authSource) || (authMechanism && !['SCRAM-SHA-256', 'SCRAM-SHA-1'].includes(authMechanism))) throw invalid();
  const hosts = uri.hosts.map((raw) => seed(raw, allowPrivate));
  const local = !uri.isSRV && hosts.every((host) => host.internal);
  const tls = options.get('tls') ?? (local ? 'false' : 'true');
  if (!['true', 'false'].includes(tls) || (!local && tls !== 'true')) {
    throw new MongoProblem('Use verified TLS for remote MongoDB hosts.');
  }
  if (uri.isSRV && (hosts.length !== 1 || uri.hosts[0].includes(':') || isIP(hosts[0].host) || hosts[0].host.split('.').length < 3)) throw invalid();
  const auth = uri.username && uri.password ? { username: decodeURIComponent(uri.username), password: decodeURIComponent(uri.password) } : null;
  if (!auth && (!local || uri.username || uri.password)) throw new MongoProblem('Provide the credentials of a read-only MongoDB user.');
  return {
    dbName, hosts, srv: uri.isSRV,
    options: {
      ...(auth && { auth, authSource }), ...(authMechanism && { authMechanism }),
      ...(options.has('replicaset') && { replicaSet: options.get('replicaset') }),
      tls: tls === 'true', ...(!allowPrivate && { lookup: lookupPublic }),
      // Never follow arbitrary addresses advertised by another server's topology.
      directConnection: true, readPreference: 'primaryPreferred', retryWrites: false, retryReads: false,
      appName: 'RepoKit', maxPoolSize: 1, connectTimeoutMS: 3000, socketTimeoutMS: 6500,
      promoteLongs: false,
    },
  };
}

export function mongoSpec(settings, allowPrivate = false) {
  try {
    return parseSpec(settings, allowPrivate);
  } catch (err) {
    if (err instanceof MongoProblem) throw err;
    throw invalid();
  }
}

export async function resolveSeeds(spec, allowPrivate, resolver = new Resolver({ timeout: 2000, tries: 1 })) {
  if (!spec.srv) return spec.hosts;
  const base = spec.hosts[0].host;
  const suffix = base.slice(base.indexOf('.'));
  const records = await resolver.resolveSrv('_mongodb._tcp.' + base);
  return records.map(({ name, port }) => {
    const host = seed(name + ':' + port, allowPrivate);
    if (!host.host.endsWith(suffix) || isIP(host.host)) throw invalid();
    return host;
  });
}

export async function withMongo(settings, config, run) {
  const spec = mongoSpec(settings, config.allowPrivateDbHosts);
  let targets;
  try {
    targets = await resolveSeeds(spec, config.allowPrivateDbHosts);
  } catch {
    throw new MongoProblem('Could not resolve the MongoDB cluster. Check the SRV hostname and DNS settings.', 502);
  }
  const deadline = Date.now() + 5500;
  for (const { host, port } of targets) {
    const remaining = deadline - Date.now();
    if (remaining < 200) break;
    let client, connected = false;
    try {
      client = new MongoClient(`mongodb://${host}:${port}`, { ...spec.options, serverSelectionTimeoutMS: Math.min(3500, remaining) });
      await client.connect();
      connected = true;
      return await run(client.db(spec.dbName));
    } catch (err) {
      if (err instanceof MongoProblem) throw err;
      if (err.code === 18 || err.code === 13) throw new MongoProblem('MongoDB refused access. Check the credentials, authSource and database read role.', 403);
      if (err.code === 50 || err.name === 'MongoOperationTimeoutError') throw new MongoProblem('The MongoDB read timed out. Narrow the query and try again.', 504);
      if (connected) throw new MongoProblem('MongoDB could not complete that read. Check the collection, query and read permissions.', 502);
    } finally {
      await client?.close().catch(() => {});
    }
  }
  throw new MongoProblem('Could not connect to MongoDB. Check the host, TLS, network access and credentials.', 502);
}
