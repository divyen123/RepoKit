import { parse } from 'sucrase/dist/parser/index.js';
import { IdentifierRole } from 'sucrase/dist/parser/tokenizer/index.js';
import { TokenType as T } from 'sucrase/dist/parser/tokenizer/types.js';
import { applyCuts } from '../page/files.js';

const FRAMES = new Set(['window', 'self', 'globalThis', 'document', 'top', 'parent']), OURS = new Set(['location', 'history']);

/**
 * A page that RepoKit runs has no real address, so scripts get one made for them. Modules receive it as a value. Classic scripts share
 * their names with each other and can't be wrapped like that, so in them `window.location` is written as `__rk_location`.
 */
export function giveAddress(code) {
  if (!/\b(?:location|history)\b/.test(code)) return code;
  let tokens;
  try { ({ tokens } = parse(code, false, false, false)); } catch { return code; }
  const word = (token) => (token?.type === T.name ? code.slice(token.start, token.end) : '');
  const declared = new Set(tokens.filter((token) => token.type === T.name && token.identifierRole !== null && token.identifierRole !== undefined && ![IdentifierRole.Access, IdentifierRole.ObjectKey, IdentifierRole.ExportAccess].includes(token.identifierRole)).map(word)), cuts = [];
  for (let i = 0; i < tokens.length; i++) {
    const name = word(tokens[i]), before = tokens[i - 1]?.type;
    if (!OURS.has(name) || tokens[i].identifierRole === IdentifierRole.ObjectKey) continue;
    if (before !== T.dot && before !== T.questionDot) { if (tokens[i].identifierRole === IdentifierRole.Access && !declared.has(name)) cuts.push([tokens[i].start, tokens[i].end, `__rk_${name}`]); continue; }
    let first = i;
    while (first >= 2 && /^(?:dot|\?\.)$/.test(tokens[first - 1].type === T.dot ? 'dot' : tokens[first - 1].type === T.questionDot ? '?.' : '') && FRAMES.has(word(tokens[first - 2]))) first -= 2;
    if (first < i && tokens[first - 1]?.type !== T.dot && !declared.has(word(tokens[first]))) cuts.push([tokens[first].start, tokens[i].end, `__rk_${name}`]);
  }
  return applyCuts(code, cuts);
}
