import { buildServer } from './app.js';
import { loadConfig } from './config.js';
import { createDbClient } from './db/client.js';
import { hideReadablePreviews, registerEnvRoutes } from './routes/envRoutes.js';
import { registerPromptRoutes } from './routes/promptRoutes.js';
import { registerSchemaRoutes } from './routes/schemaRoutes.js';
import { registerMongoRoutes } from './routes/mongoRoutes.js';

const config = loadConfig();
const { pool, db } = createDbClient(config.databaseUrl);
const app = await buildServer({
  db,
  config,
  routeRegistrars: [registerEnvRoutes, registerSchemaRoutes, registerMongoRoutes, registerPromptRoutes],
});

const close = async () => {
  await app.close();
  await pool.end();
};
process.on('SIGINT', close);
process.on('SIGTERM', close);

await app.listen({ host: config.host, port: config.port });

hideReadablePreviews(db).catch((err) => {
  app.log.error(err, 'Readable vault previews from older versions were not hidden. Restart to try again.');
});
