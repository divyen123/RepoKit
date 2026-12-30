import { ArrowLeft } from 'lucide-react';
import { useMemo } from 'react';
import { useOpenSuite } from '../../context/SuiteLink.js';
import { tablesOf } from '../../core/growth/plan.js';
import { inspectGrowthTable } from '../../core/growth/inspect.js';
import { levelBy, MIN_ROWS } from '../../core/growth/estimate.js';
import { contextOf, explainStep, fullNumber, harmlessSteps, plural, stepTitles } from '../../core/growth/words.js';
import Fixes from './Fixes.jsx';
import Sheet from './Sheet.jsx';
import Words, { Place, RouteName } from './Words.jsx';

const MEASURES = [['read', 'Rows read'], ['returned', 'Rows sent back'], ['queries', 'Queries']];

function outlook({ heavyFrom, points }) {
  if (heavyFrom === null) return points.at(-1).level ? 'It gets heavier, but not heavy, up to a million rows in every table.' : 'It stays light, even with a million rows in every table.';
  return heavyFrom === MIN_ROWS ? 'It is heavy at any size.' : `It gets heavy from about ${fullNumber(heavyFrom)} rows in every table.`;
}

/** One query: what it is for, and beside a drawing of each table why it reads that much. A harmless one gets no drawing. */
function Step({ step, tables, title, result, reasons, isHarmless, onOpenFile }) {
  const openSuite = useOpenSuite();
  const definitions = useMemo(() => {
    const used = tablesOf(step.query);
    return tables.filter((table) => table.known && used.has(table.id));
  }, [step, tables]);
  const { read, returned, queries } = result, isWrite = step.query.action !== 'read', isDrawn = ({ part }) => part !== undefined;
  return (
    <li className="rk-step" data-skipped={result.skipped || undefined} data-harmless={isHarmless || undefined}>
      <h4><Words text={title} /></h4>
      <p>{plural(read, 'row')} read{isWrite ? '' : `, ${fullNumber(returned)} sent back`}{queries > 1 ? `, in ${plural(queries, 'query', 'queries')}` : ''}</p>
      {!isHarmless && (
        <ul>
          {[...reasons.filter(isDrawn), ...reasons.filter((reason) => !isDrawn(reason))].map(({ tone, text, part }) => <li key={text} data-tone={tone}>{part === undefined ? <i aria-hidden="true" /> : <Sheet part={result.parts[part]} />}<span><Words text={text} /></span></li>)}
        </ul>
      )}
      <Place path={step.path} line={step.line} onOpenFile={onOpenFile} />
      {definitions.length > 0 && <div className="mt-2 flex flex-wrap gap-2">
        {definitions.map((table) => <button key={table.id} type="button" className="rk-dna-button"
          onClick={() => openSuite('schema', inspectGrowthTable(tables, table, step))}>Inspect {table.id} in DB Schema</button>)}
      </div>}
    </li>
  );
}

/** Everything about one route at the table size of the slider. `before` is the estimate without any fixes. */
export default function RouteDetails({ route, routes, tables, total, curve, before, estimate, fixes, switched, backText, onBack, onToggle, onOpenFile }) {
  const titles = useMemo(() => stepTitles(route, estimate), [route, estimate]), context = useMemo(() => contextOf(route, before), [route, before]), harmless = useMemo(() => harmlessSteps(route, before), [route, before]);
  const helpful = useMemo(() => fixes.filter((fix) => fix.routes.some(({ id }) => id === route.id)), [fixes, route]);
  return (
    <>
      <button type="button" className="rk-ws-ghost-btn rk-growth-back" onClick={onBack}><ArrowLeft aria-hidden="true" /> {backText}</button>
      <div className="rk-route-head">
        <h2 className="rk-lane-name"><RouteName route={route} /></h2>
        <dl>{MEASURES.map(([key, label]) => <div key={key} data-level={levelBy(key, total[key])}><dt>{label}</dt><dd>{fullNumber(total[key])}</dd></div>)}</dl>
        <p>{outlook(curve)}</p>
      </div>
      <h3>{route.steps.length === 1 ? 'Its query' : `Its ${route.steps.length} queries, in order`}</h3>
      <ol className="rk-steps">
        {route.steps.map((step) => {
          const result = total.steps.get(step.id);
          return <Step key={step.id} step={step} tables={tables} title={titles.get(step.id)} result={result} reasons={explainStep(step, result, context)} isHarmless={harmless.has(step.id)} onOpenFile={onOpenFile} />;
        })}
      </ol>
      {route.unread.length > 0 && <div><p className="rk-growth-note">{route.unread.length === 1 ? 'One more query of this route could not be read, so it is not counted.' : `${route.unread.length} more queries of this route could not be read, so they are not counted.`}</p><ul className="rk-places">{route.unread.map(({ path, line }) => <li key={`${path}:${line}`}><Place path={path} line={line} onOpenFile={onOpenFile} /></li>)}</ul></div>}
      {route.partial && <p className="rk-growth-note">This route calls more code than Growth Lab can follow, so it may send other queries too.</p>}
      {helpful.length > 0 && <><h3>What helps</h3><Fixes fixes={helpful} routes={routes} routeId={route.id} switched={switched} onToggle={onToggle} onOpenFile={onOpenFile} /></>}
      {route.callers.length > 0 && <><h3>Called from</h3><ul className="rk-places">{route.callers.map(({ path, line }) => <li key={path}><Place path={path} line={line} onOpenFile={onOpenFile} /></li>)}</ul></>}
    </>
  );
}
