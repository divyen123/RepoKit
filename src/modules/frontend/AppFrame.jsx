import { useEffect, useState } from 'react';
import AppSilent from './AppSilent.jsx';

/** A running app in a frame. `example(helperTag)` gives the page of the example, which can't reach RepoKit. */
export default function AppFrame({ app, index = 0, round, address, example, title, active, style, onHelper, children }) {
  const [html, setHtml] = useState(null), isExample = !address;
  useEffect(() => { if (!isExample || !active || html) return; import('./helperFiles.js').then(({ helperTag }) => setHtml(example(helperTag(window.location.origin)))); }, [isExample, active, html, example]);
  const common = { ref: app.frameRef(index), onLoad: () => app.greet(index), style };
  return (
    <div className="rk-app">
      {isExample ? html && <iframe key={`example ${round}`} title={title} srcDoc={html} sandbox="allow-scripts allow-forms" {...common} /> : <iframe key={`${address} ${round}`} title={address} src={address} {...common} />}
      {children}
      {!isExample && index === 0 && <AppSilent step={app.step} address={address} onHelper={onHelper} />}
    </div>
  );
}
