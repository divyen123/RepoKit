import { parse, parseExpression } from '@babel/parser';

export function walk(root, visit) {
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node.type !== 'string') continue;
    visit(node);
    for (const [key, value] of Object.entries(node)) {
      if (['loc', 'start', 'end', 'extra', 'comments', 'tokens', 'errors'].includes(key)) continue;
      if (Array.isArray(value)) {
        for (let i = value.length - 1; i >= 0; i--) if (value[i]?.type) pending.push(value[i]);
      } else if (value?.type) pending.push(value);
    }
  }
}

export function literal(node) {
  return node?.type === 'StringLiteral' || node?.type === 'Literal' && typeof node.value === 'string'
    ? node.value : null;
}

export function nameOf(node) {
  if (!node) return null;
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'StringLiteral') return node.value;
  return null;
}

export function bindingNames(node) {
  if (!node) return [];
  if (node.type === 'Identifier') return [node.name];
  if (node.type === 'ObjectPattern') return node.properties.flatMap((p) => bindingNames(p.value || p.argument));
  if (node.type === 'ArrayPattern') return node.elements.flatMap(bindingNames);
  if (node.type === 'AssignmentPattern') return bindingNames(node.left);
  if (node.type === 'RestElement') return bindingNames(node.argument);
  return [];
}

export function parseSource(content, path) {
  const ts = /\.[cm]?tsx?$/i.test(path);
  const jsx = /\.(?:[cm]?js|jsx|tsx)$/i.test(path);
  return parse(content, { sourceType: 'unambiguous', errorRecovery: true,
    plugins: [...(ts ? ['typescript'] : []), ...(jsx ? ['jsx'] : []), 'decorators-legacy'] });
}

export function analyzeSource(content, path) {
  const jsx = /\.(?:[cm]?js|jsx|tsx)$/i.test(path);
  const result = { imports: [], exports: [], symbols: [], routes: [], models: [], warnings: [] };
  let ast;
  try {
    ast = parseSource(content, path);
    if (ast.errors?.length) result.warnings.push('Source contains syntax errors. Results may be incomplete.');
  } catch {
    result.warnings.push('Source could not be parsed.');
    return result;
  }
  const exported = new Set();
  const imports = new Map();
  function addImport(source, kind, symbols = []) {
    if (source === null) return;
    const key = `${kind}:${source}`;
    const previous = imports.get(key);
    if (previous) previous.symbols = [...new Set([...previous.symbols, ...symbols])];
    else imports.set(key, { source, kind, symbols });
  }
  walk(ast.program, (node) => {
    if (node.type === 'ImportDeclaration') {
      addImport(literal(node.source), 'import', node.specifiers.map((s) => nameOf(s.imported) || (s.type === 'ImportDefaultSpecifier' ? 'default' : '*')));
    } else if (node.type === 'ExportNamedDeclaration' || node.type === 'ExportAllDeclaration') {
      if (node.source) addImport(literal(node.source), 're-export', (node.specifiers || []).map((s) => nameOf(s.local) || '*'));
      if (node.type === 'ExportAllDeclaration') exported.add('*');
      for (const s of node.specifiers || []) if (nameOf(s.exported)) exported.add(nameOf(s.exported));
      const d = node.declaration;
      if (d?.id?.name) exported.add(d.id.name);
      for (const v of d?.declarations || []) for (const n of bindingNames(v.id)) exported.add(n);
    } else if (node.type === 'ExportDefaultDeclaration') exported.add('default');
    else if (node.type === 'ImportExpression') {
      const source = literal(node.source);
      if (source === null) result.warnings.push('A dynamic import has a nonliteral target.');
      else addImport(source, 'dynamic');
    } else if (node.type === 'CallExpression') {
      if (node.callee.type === 'Import') {
        const source = literal(node.arguments[0]);
        if (source === null) result.warnings.push('A dynamic import has a nonliteral target.');
        else addImport(source, 'dynamic');
      } else if (node.callee.type === 'Identifier' && node.callee.name === 'require') {
        const source = literal(node.arguments[0]);
        if (source === null) result.warnings.push('A require call has a nonliteral target.');
        else addImport(source, 'require');
      }
      const c = node.callee;
      const method = c.type === 'MemberExpression' && !c.computed && nameOf(c.property);
      if (['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'all'].includes(method)
        && ['app', 'router', 'server'].includes(nameOf(c.object))) {
        const route = literal(node.arguments[0]);
        if (route?.startsWith('/')) result.routes.push({ method: method.toUpperCase(), path: route });
      }
      if ((method === 'model' && nameOf(c.object) === 'mongoose') ||
          (method === 'define' && nameOf(c.object) === 'sequelize')) {
        const name = literal(node.arguments[0]);
        if (name) result.models.push({ name, line: node.loc?.start.line || 1 });
      }
    } else if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression') {
      const l = node.left;
      if (nameOf(l.object) === 'exports') exported.add(nameOf(l.property) || '*');
      if (nameOf(l.object) === 'module' && nameOf(l.property) === 'exports') exported.add('default');
    }
    if (['FunctionDeclaration', 'ClassDeclaration', 'VariableDeclarator'].includes(node.type) && node.id?.type === 'Identifier') {
      const name = node.id.name;
      const value = node.init;
      const kind = node.type === 'ClassDeclaration' ? 'Class' : node.type === 'FunctionDeclaration' ||
        ['ArrowFunctionExpression', 'FunctionExpression'].includes(value?.type) ? 'Function' : null;
      if (kind) result.symbols.push({ name, kind: jsx && kind === 'Function' && /^[A-Z]/.test(name) ? 'Component' : kind, line: node.loc?.start.line || 1 });
      if (node.type === 'ClassDeclaration' && node.decorators?.some((d) =>
        nameOf(d.expression?.callee || d.expression) === 'Entity')) {
        result.models.push({ name, line: node.loc?.start.line || 1 });
      }
    }
  });
  result.imports = [...imports.values()];
  result.exports = [...exported];
  result.warnings = [...new Set(result.warnings)];
  return result;
}

// Read a restricted subset of configuration syntax without executing it.
export function readStaticConfig(content) {
  try {
    const node = parseExpression(content, { plugins: ['typescript'] });
    function value(n) {
      if (!n) return null;
      if (['StringLiteral', 'NumericLiteral', 'BooleanLiteral'].includes(n.type)) return n.value;
      if (n.type === 'ArrayExpression') return n.elements.map(value);
      if (n.type === 'ObjectExpression') {
        const out = Object.create(null);
        for (const p of n.properties) {
          const key = !p.computed && nameOf(p.key);
          if (key && p.type === 'ObjectProperty') out[key] = value(p.value);
        }
        return out;
      }
      if (n.type === 'CallExpression' && nameOf(n.callee) === 'defineConfig') return value(n.arguments[0]);
      return null;
    }
    return value(node);
  } catch { return null; }
}

export function readViteAliases(content) {
  try {
    const ast = parse(content, { sourceType: 'module', plugins: ['typescript'] });
    const aliases = {};
    walk(ast.program, (node) => {
      if (node.type !== 'ObjectProperty' || nameOf(node.key) !== 'alias' || node.value.type !== 'ObjectExpression') return;
      for (const p of node.value.properties) {
        const key = !p.computed && nameOf(p.key);
        if (!key || p.type !== 'ObjectProperty') continue;
        let target = literal(p.value);
        const v = p.value;
        if (v.type === 'CallExpression' && v.callee.type === 'MemberExpression' &&
          ['resolve', 'join'].includes(nameOf(v.callee.property)) && nameOf(v.arguments[0]) === '__dirname') {
          const parts = v.arguments.slice(1).map(literal);
          if (parts.every((part) => part !== null)) target = parts.join('/');
        }
        if (target !== null) aliases[key] = target;
      }
    });
    return aliases;
  } catch { return {}; }
}
