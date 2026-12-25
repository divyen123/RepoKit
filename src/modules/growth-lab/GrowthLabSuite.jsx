import { useState } from 'react';
import { GROWTH_SAMPLE } from '../../data/growthSample.js';
import { useGrowthModel } from '../../hooks/useGrowthModel.js';
import GrowthLab from './GrowthLab.jsx';
import './growth-lab.css';

const READS = 'Growth Lab reads JavaScript and TypeScript: routes of Express, Fastify, Hono, Koa, NestJS, Next.js and similar, with queries in SQL, Drizzle, Prisma, Mongoose, Sequelize, TypeORM, Knex, Kysely or Supabase.';

function Message({ title, children, actions }) {
  return <div className="rk-empty-state h-full"><p className="text-sm font-semibold">{title}</p><p className="mt-1 max-w-md text-xs text-[var(--text-muted)]" role="status">{children}</p>{actions && <div className="mt-3">{actions}</div>}</div>;
}

/** Shows which routes of the open project get heavy as its tables grow. Everything is read in the browser. */
export default function GrowthLabSuite({ active, repoFiles, repoName, onOpenProject, onOpenFile }) {
  const [wantsExample, setWantsExample] = useState(false), isExample = !repoFiles || wantsExample;
  const example = useGrowthModel(GROWTH_SAMPLE.files, active && isExample), project = useGrowthModel(repoFiles, active && !isExample);
  const { model, counted, recount, done, total, error } = isExample ? example : project;

  const openExample = !isExample && <button type="button" className="rk-dna-button" onClick={() => setWantsExample(true)}>Show the example shop</button>;
  if (error) return <Message title="This project could not be read" actions={openExample}>{error}</Message>;
  if (!model) return <Message title="Reading routes and queries">{total ? `${Math.round((done / total) * 100)}% done…` : 'Starting…'}</Message>;
  if (!model.routes.length) return <Message title="No routes in this project" actions={openExample}>{READS}</Message>;
  if (!model.routes.some((route) => route.steps.length)) return <Message title="No database queries in this project" actions={openExample}>{`Its ${model.routes.length === 1 ? 'route was' : `${model.routes.length} routes were`} found, but no query that Growth Lab can read. ${READS}`}</Message>;
  return (
    <GrowthLab key={isExample ? 'example' : `project ${repoName}`} active={active} model={model} counted={counted} onRecount={recount} name={isExample ? GROWTH_SAMPLE.name : repoName} onOpenFile={isExample ? null : onOpenFile}
      notice={isExample && (
        <div className="rk-growth-notice">
          <p>This is an example shop. {repoFiles ? 'Your own project is still open.' : 'Open a project to see how your own routes grow. Nothing leaves your browser.'}</p>
          <button type="button" className="rk-dna-button" onClick={repoFiles ? () => setWantsExample(false) : onOpenProject}>{repoFiles ? 'Back to my project' : 'Open a project'}</button>
        </div>
      )} />
  );
}
