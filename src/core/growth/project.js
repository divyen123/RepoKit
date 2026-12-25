import { collectAliases, createResolver } from '../repository/resolution.js';
import { bindingNames, nameOf, parseSource, readStaticConfig, readViteAliases } from '../repository/sourceAnalysis.js';
import { isMember, memberName } from './ast.js';

const SCRIPT = /\.[cm]?[jt]sx?$/i;

/** Parses files only when something asks for them, and finds where an imported name was first declared. */
export function createProject(contents, scanned) {
  const programs = new Map(), declarations = new Map();
  let findImport = null;

  function program(path) {
    if (programs.has(path)) return programs.get(path);
    let found = null;
    try { if (SCRIPT.test(path) && contents.has(path)) found = parseSource(contents.get(path), path).program; } catch { /* Cannot be read, so it adds nothing. */ }
    programs.set(path, found);
    return found;
  }

  /** Top-level names of a file. `module.exports = …` and `export default …` are stored as "default". */
  function declared(path) {
    if (declarations.has(path)) return declarations.get(path);
    const names = new Map();
    declarations.set(path, names);
    for (const statement of program(path)?.body || []) {
      const node = /^Export(?:Named|Default)Declaration$/.test(statement.type) ? statement.declaration : statement;
      if (!node) continue;
      if (node.type === 'VariableDeclaration') for (const item of node.declarations) for (const name of bindingNames(item.id)) names.set(name, item);
      else if (/^(?:Function|Class)Declaration$/.test(node.type) && node.id) names.set(node.id.name, node);
      if (statement.type === 'ExportDefaultDeclaration' && node.type !== 'Identifier') names.set('default', node);
      if (statement.type !== 'ExpressionStatement') continue;
      for (let item = statement.expression; item?.type === 'AssignmentExpression'; item = item.right) {
        const { left, right } = item;
        if (!isMember(left) || right.type === 'AssignmentExpression') continue;
        if (nameOf(left.object) === 'module' && memberName(left) === 'exports') names.set('default', right);
        else if (nameOf(left.object) === 'exports' || (isMember(left.object) && memberName(left.object) === 'exports')) if (!names.has(memberName(left))) names.set(memberName(left), right);
      }
    }
    return names;
  }

  /** Follows imports and re-exports. `name: '*'` stands for everything a file exports. */
  function locate(path, name, seen = new Set()) {
    if (declared(path).has(name)) return { path, name };
    const imported = scanned.get(path)?.imports.get(name);
    return imported ? follow(imported, seen) : null;
  }

  function follow({ from, name }, seen) {
    if (!from) return null;
    if (from.startsWith('npm:')) return { external: from.slice(4), name };
    return name === '*' ? { path: from, name } : exported(from, name, seen);
  }

  function exported(path, name, seen = new Set()) {
    const facts = scanned.get(path), key = `${path}\0${name}`;
    if (!facts || seen.has(key)) return null;
    seen.add(key);
    const entry = facts.exports.get(name);
    if (entry?.local) return entry.member && entry.local === 'default' ? { path, name: 'default', member: entry.member } : locate(path, entry.local, seen);
    if (entry) return follow(entry, seen);
    if (name === 'default') return facts.exports.size ? { path, name: '*' } : null; // require() of a file with named exports
    for (const star of facts.stars) { const found = star && !star.startsWith('npm:') && exported(star, name, seen); if (found) return found; }
    return null;
  }

  /** The file behind `import('./x.js')` or `require('./x')`, as a project path or `npm:package`. */
  function resolve(from, source) {
    findImport ||= createResolver([...contents.keys()], collectAliases([...contents].map(([path, content]) => ({ path, content })), readStaticConfig, readViteAliases));
    const { kind, target } = findImport(from, source);
    return kind === 'internal' ? target : kind === 'external' ? `npm:${target}` : null;
  }

  return { contents, scanned, program, declared, locate, exported, resolve };
}
