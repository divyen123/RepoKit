import { RotateCcw } from 'lucide-react';
import { Component } from 'react';

/** After an update, files of the version that is open can be gone. Trying again does not help then, only loading RepoKit anew. */
const isMissingFile = (error) => /preload css|dynamically imported module|importing a module|module script/i.test(error?.message || '');

/**
 * Keeps a mistake in one part of RepoKit from leaving the whole window empty. `name` is what the part is called.
 * It starts again when `resetKey` changes. `children` of `more` are further ways out, next to the button.
 */
export default class ErrorBoundary extends Component {
  state = { error: null, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error) { return { error: error || new Error('Unknown') }; }

  static getDerivedStateFromProps({ resetKey }, state) { return resetKey === state.resetKey ? null : { error: null, resetKey }; }

  render() {
    const { error } = this.state, { name, isWholeApp, more, children } = this.props;
    if (!error) return children;
    const isMissing = isMissingFile(error), reload = isMissing || isWholeApp;
    return (
      <div className="rk-crash" role="alert" data-whole={isWholeApp || undefined}>
        <h2>{isMissing ? `${name} did not load` : `${name} stopped working`}</h2>
        <p>{isMissing ? 'RepoKit was updated while it was open, or the connection was lost.' : 'A mistake in RepoKit is the reason, not your files.'} {reload ? 'Load RepoKit again to go on. A project that was open has to be opened again.' : 'Everything else is still open.'}</p>
        <div>
          <button type="button" className="rk-cta rk-ws-btn" onClick={() => { if (reload) window.location.reload(); else this.setState({ error: null }); }}><RotateCcw aria-hidden="true" /> {reload ? 'Load RepoKit again' : 'Open it again'}</button>
          {!reload && more}
        </div>
        <details><summary>What happened</summary><code>{error.message || String(error)}</code></details>
      </div>
    );
  }
}
