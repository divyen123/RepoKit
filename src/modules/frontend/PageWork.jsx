import { AppWindow, FileCode, PackageOpen } from 'lucide-react';
import { usePage } from '../../context/PageContext.js';

/** How far a page of the project is, a question about its packages, or why it can't be shown. `built` are finished sites that open instead. */
export default function PageWork({ work, built, onOpen }) {
  const { answerWork, stopWork, showLive } = usePage(), { path, step, count, packages, isFetching, reason } = work, others = built.filter((name) => name !== path);
  if (step === 'choose') {
    return (
      <section className="rk-fe-work">
        <h3>Open {path}</h3>
        <p>Preview the HTML and styles without JavaScript. Apps such as React may appear blank until you run them.</p>
        <p>Only run projects you trust. The sandbox runs this project’s code and installed packages in an isolated frame.</p>
        <div className="rk-fe-save">
          <button type="button" className="rk-cta rk-ws-btn" onClick={() => answerWork(false)}><FileCode aria-hidden="true" /> Preview without scripts</button>
          <button type="button" className="rk-dna-button" onClick={() => answerWork(true)}><AppWindow aria-hidden="true" /> Run app in sandbox</button>
          <button type="button" className="rk-ws-ghost-btn" onClick={stopWork}>Cancel</button>
        </div>
      </section>
    );
  }
  if (step === 'ask') {
    const [one] = packages, isOne = packages.length === 1;
    return (
      <section className="rk-fe-work" role="alert">
        <h3>{isOne ? `${one.name} is not in this folder` : `${packages.length} packages are not in this folder`}</h3>
        <p>{path} needs {isOne ? 'it' : 'them'}, but the folder has no copy in <code>node_modules</code>.</p>
        <ul className="rk-fe-packages rk-scroll" aria-label="Packages">{packages.map(({ name }) => <li key={name}>{name}</li>)}</ul>
        <p>RepoKit can read {isOne ? 'it' : 'them'} from jsDelivr, a public copy of npm. It receives package names, versions and paths for these packages and their dependencies. Your code stays here. You can also run <code>npm install</code> in the project and open it again.</p>
        <div className="rk-fe-save"><button type="button" className="rk-cta rk-ws-btn" onClick={() => answerWork(true)}><PackageOpen aria-hidden="true" /> Get {isOne ? 'it' : 'them'} from jsDelivr</button><button type="button" className="rk-dna-button" onClick={() => answerWork(false)}>Open without {isOne ? 'it' : 'them'}</button><button type="button" className="rk-ws-ghost-btn" onClick={stopWork}>Cancel</button></div>
      </section>
    );
  }
  if (step === 'failed') {
    return (
      <section className="rk-fe-work" role="alert">
        <h3>{path} could not be shown</h3>
        <p>{reason.text}</p>
        {reason.kind === 'language' && <p>{others.length ? 'The folder also has a finished copy of the site, which RepoKit can show.' : 'Build the site once, so that its folder has a finished copy, or start the app and use the bookmark.'}</p>}
        <div className="rk-fe-save">
          {others.slice(0, 2).map((name) => <button key={name} type="button" className="rk-cta rk-ws-btn" onClick={() => onOpen(name)}><FileCode aria-hidden="true" /> Open {name}</button>)}
          {work.runApp && reason.kind !== 'language' && <button type="button" className="rk-dna-button" onClick={() => showLive({ path })}><AppWindow aria-hidden="true" /> Watch it run</button>}
          <button type="button" className="rk-dna-button" onClick={() => onOpen(path)}>Try again</button>
          <button type="button" className="rk-ws-ghost-btn" onClick={stopWork}>Back to the list</button>
        </div>
      </section>
    );
  }
  return (
    <section className="rk-fe-work">
      <h3>Opening {path}</h3>
      <p role="status">{step === 'run' ? 'The page is starting…' : isFetching ? `Getting packages…${count ? ` ${count.toLocaleString()} files` : ''}` : `Reading the files it needs…${count ? ` ${count.toLocaleString()} so far` : ''}`}</p>
      <div className="rk-fe-going" aria-hidden="true"><i /></div>
      <div className="rk-fe-save"><button type="button" className="rk-dna-button" onClick={stopWork}>Cancel</button></div>
    </section>
  );
}
