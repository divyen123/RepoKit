// Vercel settings for the website. The server in apps/server runs on Render: see render.yaml.
// Vercel runs this file on every deploy, so it can read the server's address from the project's API_URL setting.
// Steps: README.md, "Deploying".

/** Accepts the address the way people paste it: without https://, or with a "/" or a page at the end. */
function serverAddress(text) {
  const address = String(text || '').trim();
  if (!address) return '';
  const url = new URL(/^https?:\/\//i.test(address) ? address : `https://${address}`);
  if (url.protocol !== 'https:') throw new Error('API_URL must start with https://, because passwords pass through it.');
  return url.origin;
}

const server = serverAddress(process.env.API_URL);
if (!server) console.warn('API_URL is not set, so signing in and saving are off. Repository Hub works without it.');

export const config = {
  framework: 'vite',
  // The browser only talks to this site, which passes /api on to the server. With two addresses, browsers would
  // hold back the sign-in cookie.
  rewrites: server ? [{ source: '/api/:path*', destination: `${server}/api/:path*` }] : [],
  // Other sites can't show RepoKit inside a frame and trick someone into clicking "Reveal".
  headers: [{ source: '/(.*)', headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'none'" }] }],
};
