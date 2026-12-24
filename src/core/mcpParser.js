let nextImportId = 1;

export function parseExistingMcpConfig(rawJson) {
  if (!rawJson || !String(rawJson).trim()) {
    return { schemaFormat: 'mcpServers', servers: [], warnings: [], error: 'File is empty.' };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      schemaFormat: 'mcpServers',
      servers: [],
      warnings: [],
      error: `Invalid JSON: ${err?.message || 'parse error'}`,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      schemaFormat: 'mcpServers',
      servers: [],
      warnings: [],
      error: 'Expected a JSON object containing "mcpServers" or "servers".',
    };
  }

  let schemaFormat = null;
  if (parsed.mcpServers && typeof parsed.mcpServers === 'object' && !Array.isArray(parsed.mcpServers)) {
    schemaFormat = 'mcpServers';
  } else if (parsed.servers && typeof parsed.servers === 'object' && !Array.isArray(parsed.servers)) {
    schemaFormat = 'servers';
  } else {
    return {
      schemaFormat: 'mcpServers',
      servers: [],
      warnings: [],
      error: 'No "mcpServers" or "servers" object found at the root of the config.',
    };
  }

  const warnings = [];
  const servers = [];

  for (const [name, config] of Object.entries(parsed[schemaFormat])) {
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      warnings.push(`Skipped "${name}" because its value is not an object.`);
      continue;
    }

    if (config.url && !config.command) {
      warnings.push(`"${name}" uses remote "url" transport; RepoKit currently edits stdio command servers.`);
    }

    const args = Array.isArray(config.args) ? config.args.map(String) : [];
    const env =
      config.env && typeof config.env === 'object' && !Array.isArray(config.env)
        ? Object.entries(config.env).map(([key, value]) => ({
            key: String(key),
            value: String(value ?? ''),
          }))
        : [];

    servers.push({
      id: `imp-${Date.now()}-${nextImportId++}`,
      name: String(name),
      command: String(config.command || ''),
      argsText: args.join('\n'),
      env,
    });
  }

  return { schemaFormat, servers, warnings, error: null };
}
