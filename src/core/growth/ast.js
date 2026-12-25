import { literal, nameOf } from '../repository/sourceAnalysis.js';

// Small helpers for reading parsed code. The larger readers in this folder all lean on them.

export const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression',
  'ObjectMethod', 'ClassMethod', 'ClassPrivateMethod']);
const WRAPPERS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion',
  'TSInstantiationExpression', 'ParenthesizedExpression', 'AwaitExpression', 'ChainExpression']);

export const isMember = (node) => node?.type === 'MemberExpression' || node?.type === 'OptionalMemberExpression';
export const isCall = (node) => node?.type === 'CallExpression' || node?.type === 'OptionalCallExpression';
export const isFunction = (node) => FUNCTIONS.has(node?.type);
export const lineOf = (node) => node?.loc?.start.line || 1;

/** The value inside `await x`, `x as T`, `x!` and brackets. */
export function unwrap(node) {
  let value = node;
  while (WRAPPERS.has(value?.type)) value = value.expression || value.argument;
  return value;
}

/** The name after the dot, or the text between square brackets. */
export const memberName = (node) => (node.computed ? literal(node.property) : nameOf(node.property) ?? (node.property?.type === 'PrivateName' ? `#${nameOf(node.property.id)}` : null));
export const keyName = (node) => (node.computed ? literal(node.key) : nameOf(node.key) ?? (node.key?.type === 'PrivateName' ? `#${nameOf(node.key.id)}` : node.key?.type === 'NumericLiteral' ? String(node.key.value) : null));

/** The last name of `a.b.c`, so `mongoose.Schema` and `Schema` read the same. */
export function lastName(node) {
  const value = unwrap(node);
  return value?.type === 'Identifier' ? value.name : isMember(value) ? memberName(value) : null;
}

/** Text without inserted values, from quotes or backticks. */
export function plainText(node) {
  const value = unwrap(node);
  return value?.type === 'TemplateLiteral' && !value.expressions.length ? value.quasis[0].value.cooked : literal(value);
}

/** The parts of an object that are written out, by name. */
export function properties(node) {
  const value = unwrap(node), found = new Map();
  if (value?.type !== 'ObjectExpression') return found;
  for (const property of value.properties) {
    const key = property.type === 'SpreadElement' ? null : keyName(property);
    if (key) found.set(key, property.type === 'ObjectMethod' ? property : property.value);
  }
  return found;
}

/** What a short function gives back: `() => users.id`, or the value after its first `return`. */
export function returned(node) {
  const fn = unwrap(node);
  if (!isFunction(fn)) return null;
  if (fn.body?.type !== 'BlockStatement') return unwrap(fn.body);
  return unwrap(fn.body.body.find((statement) => statement.type === 'ReturnStatement')?.argument);
}

/** A chain such as `text('email').notNull().unique()`, as its first call and the calls after it. */
export function callChain(node) {
  const calls = [];
  let value = unwrap(node);
  while (isCall(value) && isMember(value.callee)) {
    const inner = unwrap(value.callee.object);
    if (!isCall(inner)) break;
    calls.unshift({ name: memberName(value.callee), args: value.arguments });
    value = inner;
  }
  return isCall(value) ? { base: value, name: lastName(value.callee), args: value.arguments, calls } : null;
}
