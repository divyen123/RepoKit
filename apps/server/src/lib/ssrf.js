import { lookup } from 'node:dns';
import { BlockList, isIP, Socket } from 'node:net';

const PRIVATE_ADDRESS_ERROR = 'This database host is on a private network, which this server blocks. '
  + 'Set ALLOW_PRIVATE_DB_HOSTS=true on the server to allow it.';

// Settings after the "?" that swap in a different host, or make the driver read files on this server.
const BLOCKED_SETTINGS = ['host', 'sslcert', 'sslkey', 'sslrootcert'];

// Loopback, private networks, CGNAT, and link-local, which includes cloud metadata at 169.254.169.254.
const PRIVATE_IPV4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16],
];
const PRIVATE_IPV6 = [['::', 96], ['fc00::', 7], ['fe80::', 10]];

const privateAddresses = new BlockList();
for (const [start, bits] of PRIVATE_IPV4) {
  privateAddresses.addSubnet(start, bits, 'ipv4'); // also matches the IPv6 spelling, ::ffff:10.0.0.1
  privateAddresses.addSubnet(`64:ff9b::${start}`, 96 + bits, 'ipv6'); // the same range behind a NAT64 gateway
}
for (const [start, bits] of PRIVATE_IPV6) privateAddresses.addSubnet(start, bits, 'ipv6');

export function isPrivateAddress(ip) {
  const [address] = ip.split('%'); // drops the interface name in fe80::1%eth0
  return privateAddresses.check(address, isIP(address) === 4 ? 'ipv4' : 'ipv6');
}

export function lookupPublic(hostname, options, callback) {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    if (addresses.some(({ address }) => isPrivateAddress(address))) return callback(new Error(PRIVATE_ADDRESS_ERROR));
    if (options.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

/**
 * Socket for `pg` that refuses private addresses at the moment it connects. validatePostgresUrl
 * reads only the URL, and a public-looking name can still point at a private address.
 */
export function createPublicOnlySocket() {
  const socket = new Socket();
  const connect = socket.connect.bind(socket);
  socket.connect = (port, host) => {
    // Without a host, pg is opening a Unix socket file on this machine.
    if (!host || (isIP(host) && isPrivateAddress(host))) return socket.destroy(new Error(PRIVATE_ADDRESS_ERROR));
    return connect({ port, host, lookup: lookupPublic });
  };
  return socket;
}

export function validatePostgresUrl(rawUrl, { allowPrivateHosts = false } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, error: 'Invalid PostgreSQL connection URL.' };
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    return { ok: false, error: 'Only postgres:// and postgresql:// URLs are supported.' };
  }
  let hostname = parsed.hostname;
  try {
    // An http URL decodes the host and expands forms such as 2130706433. A postgres URL keeps it as typed.
    hostname = new URL(`http://${hostname}`).hostname;
  } catch {
    // Keep the host as typed. createPublicOnlySocket still checks where it leads.
  }
  hostname = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!hostname) return { ok: false, error: 'Database hostname is required.' };

  if (!allowPrivateHosts) {
    const setting = BLOCKED_SETTINGS.find((name) => parsed.searchParams.has(name));
    if (setting) return { ok: false, error: `Remove "${setting}" from the connection URL. It is not allowed in hosted mode.` };
    if (
      hostname === 'localhost'
      || hostname.endsWith('.local')
      || hostname.endsWith('.internal')
      || hostname === 'metadata.google.internal'
    ) {
      return { ok: false, error: 'Private or loopback database hosts are blocked in hosted mode.' };
    }
    const ipType = isIP(hostname);
    if (ipType === 4 && isPrivateAddress(hostname)) {
      return { ok: false, error: 'Private, loopback, or metadata IPv4 addresses are blocked.' };
    }
    if (ipType === 6 && isPrivateAddress(hostname)) {
      return { ok: false, error: 'Private or link-local IPv6 addresses are blocked.' };
    }
  }

  return {
    ok: true,
    hostname,
    port: parsed.port ? Number(parsed.port) : 5432,
    database: parsed.pathname.replace(/^\//, ''),
  };
}
