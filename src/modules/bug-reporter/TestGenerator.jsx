import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { copyToClipboard, downloadTextFile } from '../../core/download.js';
import { playwrightTest, startPath, testIssue } from '../../core/helper/playwright.js';
import { cleanNote } from '../../core/helper/report.js';

export default function TestGenerator({ report, scenario, onClose }) {
  const dialog = useRef(null);
  const [config, setConfig] = useState(() => {
    const expected = cleanNote(report.details.expected || '');
    return {
      title: 'Regression test', path: report.recording?.path || startPath(report.page.url),
      actions: report.recording?.actions || [], target: report.testSelector || '', checkpoints: [],
      assertion: 'text', expected: expected.includes('[hidden]') ? '' : expected, scenario,
    };
  });
  const [source, setSource] = useState(null), [status, setStatus] = useState('');
  const { actions, assertion } = config;
  const checks = config.checkpoints;
  const update = (checkpoints) => { setConfig({ ...config, checkpoints }); setStatus(''); };
  const issue = testIssue(config);
  const code = source ?? (issue ? '' : playwrightTest(config));
  const field = (name) => ({ value: config[name], onChange: (e) => { setConfig({ ...config, [name]: e.target.value }); setStatus(''); } });
  useEffect(() => { dialog.current.showModal(); }, []);
  return (
    <dialog className="rk-source-dialog rk-test-generator" ref={dialog} aria-label="Playwright test" onClose={onClose}>
      <header><h2>Playwright test</h2><button type="button" className="rk-ws-icon-btn" aria-label="Close test" onClick={() => dialog.current.close()}><X /></button></header>
      <p>Set Playwright’s baseURL to your test app. Check the path, selectors and expected result before running. Replaying actions can change server data.</p>
      <fieldset disabled={source !== null}>
        <label>Test name<input className="rk-ws-input" {...field('title')} /></label>
        <label>Starting path<input className="rk-ws-input" {...field('path')} /></label>
        <label>Check<select className="rk-ws-input" {...field('assertion')}>
          <option value="text">Page shows exact text</option>
          <option value="contains">Element contains text</option>
          <option value="visible">Element is visible</option>
          <option value="hidden">Element is hidden</option>
        </select></label>
        {assertion !== 'text' && <label>Element selector<input className="rk-ws-input" {...field('target')} /></label>}
        {['contains', 'text'].includes(assertion) && <label>Expected text<input className="rk-ws-input" placeholder="Payment failed" {...field('expected')} /></label>}
        {scenario && <label className="rk-test-route"><input type="checkbox" checked={!!config.scenario}
          onChange={(e) => setConfig({ ...config, scenario: e.target.checked ? scenario : null })} /> Include {scenario.method} {scenario.path} from Network Chaos</label>}
      </fieldset>
      <p>{actions.length ? `${actions.length} recorded action${actions.length === 1 ? '' : 's'}.` : 'No actions recorded. This test opens the page and checks the result.'} {actions.some((a) => ['fill', 'selectOption'].includes(a.method)) && 'Supply test values in the numbered REPOKIT_INPUT environment variables.'}</p>
      {checks.map((check, i) => {
        function bind(name) {
          return { value: check[name], onChange: (e) => update(checks.map((item) => item !== check ? item :
            { ...item, [name]: name === 'after' ? Number(e.target.value) : e.target.value })) };
        }
        return <fieldset key={i} disabled={source !== null}>
          <label>Check {i + 1} after<select className="rk-ws-input" {...bind('after')}>
            <option value={0}>Navigation</option>
            {actions.map(({ selector, method }, j) => <option key={j} value={j + 1}>{j + 1} · {method} · {selector}</option>)}
          </select></label>
          <label>Condition {i + 1}<select className="rk-ws-input" {...bind('assertion')}>
            <option value="text">Page shows exact text</option>
            <option value="contains">Element contains text</option>
            <option value="visible">Element is visible</option>
            <option value="hidden">Element is hidden</option>
          </select></label>
          {check.assertion !== 'text' && <label>Selector {i + 1}<input className="rk-ws-input" {...bind('target')} /></label>}
          {['text', 'contains'].includes(check.assertion) && <label>Text {i + 1}<input className="rk-ws-input" {...bind('expected')} /></label>}
          <button type="button" className="rk-dna-button" onClick={() => update(checks.filter((item) => item !== check))}>Remove check {i + 1}</button>
        </fieldset>;
      })}
      <button type="button" className="rk-dna-button" disabled={source !== null || checks.length >= 12}
        onClick={() => update([...checks, { assertion: 'text', after: actions.length, expected: '', target: config.target }])}>Add checkpoint</button>
      {issue ? <p role="status">{issue}</p> : <>
        <label>Editable test<textarea rows={13} aria-label="Playwright code" spellCheck={false} autoComplete="off" value={code}
          onChange={(e) => { setSource(e.target.value); setStatus(''); }} /></label>
        {source !== null && <button type="button" className="rk-dna-button" onClick={() => { setSource(null); setStatus(''); }}>Discard code edits and unlock settings</button>}
      </>}
      <div className="rk-test-export">
        <span role="status">{status}</span>
        <button type="button" className="rk-dna-button" disabled={!code.trim()} onClick={async () => setStatus((await copyToClipboard(code)).ok ? 'Test copied' : 'Copy failed. Select the code to copy it.')}>Copy test</button>
        <button type="button" className="rk-cta rk-ws-btn" disabled={!code.trim()} onClick={() => downloadTextFile('regression.spec.js', code, 'text/javascript;charset=utf-8')}>Download test</button>
      </div>
    </dialog>
  );
}
