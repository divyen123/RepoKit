#!/usr/bin/env node
import { writeFileSync, renameSync, chmodSync } from 'node:fs';
import { resolve } from 'node:path';

function parseArgs(argv) {
  const args = { cmd: argv[2] || 'help', env: 'development', out: '.env', stdout: false };
  for (let i = 3; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--env' && argv[i + 1]) args.env = argv[++i];
    else if (a === '--out' && argv[i + 1]) args.out = argv[++i];
    else if (a === '--stdout') args.stdout = true;
    else if (a === '--api' && argv[i + 1]) args.api = argv[++i];
  }
  return args;
}

function escapeEnvValue(value) {
  const s = String(value ?? '');
  if (/[\s#"']/.test(s)) return JSON.stringify(s);
  return s;
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.cmd !== 'pull') {
    console.log('Usage: REPOKIT_TOKEN=rk_pat_... REPOKIT_API_URL=https://api.example.com node repokit-env.mjs pull --env development --out .env [--stdout]');
    process.exit(args.cmd === 'help' ? 0 : 1);
  }

  const token = process.env.REPOKIT_TOKEN;
  const apiUrl = (args.api || process.env.REPOKIT_API_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
  if (!token) {
    console.error('Error: REPOKIT_TOKEN environment variable is required.');
    process.exit(1);
  }

  const url = `${apiUrl}/api/cli/env/pull?environment=${encodeURIComponent(args.env)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    let reason = body || res.statusText;
    try { reason = JSON.parse(body).error || reason; } catch { /* not an answer from RepoKit's server */ }
    console.error(`Failed to pull env (${res.status}): ${reason}`);
    process.exitCode = 1; // process.exit() after a request crashes Node on Windows
    return;
  }

  const payload = await res.json();
  const keys = Object.keys(payload.entries || {}).sort();
  const content = [
    `# Pulled from RepoKit (${payload.project} / ${payload.environment})`,
    ...keys.map((k) => `${k}=${escapeEnvValue(payload.entries[k])}`),
    '',
  ].join('\n');

  if (args.stdout) {
    process.stdout.write(content);
    return;
  }

  const target = resolve(process.cwd(), args.out);
  const tmp = `${target}.repokit.tmp`;
  writeFileSync(tmp, content, { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, target);
  try { chmodSync(target, 0o600); } catch { /* Windows NTFS ignores POSIX mode */ }
  console.log(`Wrote ${keys.length} key(s) for "${payload.environment}" to ${target}`);
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exitCode = 1;
});
