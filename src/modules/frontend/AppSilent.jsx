/** Says why nothing comes from the app, and what to do about it. */
export default function AppSilent({ step, address, onHelper, className = 'rk-app-silent' }) {
  if (step === 'blocked') return <div className={className} role="status"><h3>Your browser keeps RepoKit out</h3><p>RepoKit is a website, so the browser asks before it may open an app on your computer. Click the icon beside RepoKit’s address, allow access to apps on this device or the local network, and open your app again.</p></div>;
  if (step !== 'silent') return null;
  return <div className={className} role="status"><h3>Your app doesn’t answer</h3><p>Is it running at {address}? If you can see it here, it only needs the helper: a small script that passes on what RepoKit asks for.</p><button type="button" className="rk-cta rk-ws-btn" onClick={onHelper}>Get the helper</button></div>;
}
