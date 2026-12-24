// Safe pure Markdown parser returning plain block/inline AST nodes (never raw HTML).
// External images are represented as safe placeholder nodes so no external fetches occur.

const UNSAFE_SCHEME_RE = /^(?:javascript|vbscript|data|file):/i;

export function parseInlineTokens(text) {
  const input = String(text || '');
  const tokens = [];
  const pattern = /!\[([^\]]*)\]\(([^)\s]+)\)|\[([^\]]+)\]\(([^)\s]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|~~([^~]+)~~/g;
  let last = 0;
  let match;
  while ((match = pattern.exec(input)) !== null) {
    if (match.index > last) tokens.push({ type: 'text', value: input.slice(last, match.index) });
    if (match[1] !== undefined) {
      tokens.push({ type: 'image-omitted', alt: match[1] || 'image' });
    } else if (match[3] !== undefined) {
      const href = match[4];
      const safe = !UNSAFE_SCHEME_RE.test(href.trim()) && /^(?:https?:\/\/|#|\.\/|\/)/i.test(href.trim());
      tokens.push({ type: 'link', text: match[3], href: safe ? href.trim() : null });
    } else if (match[5] !== undefined) {
      tokens.push({ type: 'code', value: match[5] });
    } else if (match[6] !== undefined) {
      tokens.push({ type: 'strong', value: match[6] });
    } else if (match[7] !== undefined) {
      tokens.push({ type: 'em', value: match[7] });
    } else if (match[8] !== undefined) {
      tokens.push({ type: 'del', value: match[8] });
    }
    last = pattern.lastIndex;
  }
  if (last < input.length) tokens.push({ type: 'text', value: input.slice(last) });
  return tokens;
}

function splitTableRow(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

export function parseMarkdownBlocks(markdown) {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    // Fenced code block
    const fence = line.match(/^\s*```([\w+-]*)\s*$/);
    if (fence) {
      const lang = fence[1] || '';
      const codeLines = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: 'code', lang, value: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Heading
    const heading = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2] });
      i++;
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'blockquote', text: quoteLines.join('\n') });
      continue;
    }

    // Markdown table
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Unordered or ordered list
    const ulMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
    const olMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items = [];
      const matcher = ordered ? /^(\s*)\d+\.\s+(.*)$/ : /^(\s*)[-*+]\s+(.*)$/;
      while (i < lines.length) {
        const m = lines[i].match(matcher);
        if (!m) break;
        const raw = m[2];
        const checkbox = !ordered ? raw.match(/^\[([ xX])\]\s+(.*)$/) : null;
        items.push({
          indent: Math.floor((m[1] || '').length / 2),
          checked: checkbox ? checkbox[1].toLowerCase() === 'x' : null,
          text: checkbox ? checkbox[2] : raw,
        });
        i++;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    // Paragraph (stop before next block construct)
    const paraLines = [];
    while (i < lines.length && lines[i].trim()
      && !/^\s*(?:```|#{1,6}\s|>\s?|[-*+]\s|\d+\.\s|(?:---|\*\*\*|___)\s*$)/.test(lines[i])) {
      paraLines.push(lines[i]);
      i++;
    }
    if (paraLines.length) blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
  }
  return blocks;
}
