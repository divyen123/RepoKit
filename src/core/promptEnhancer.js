import { estimateTokens } from './tokenEstimator.js';

export const SAMPLE_VERBOSE_PROMPT = `Hello! I would like you to please act as a very helpful and experienced senior software engineer.

Could you please kindly take a look at the following customer support ticket in order to classify it accurately?
Due to the fact that our backend system needs to parse your response automatically, it is important that you make sure to return valid JSON only.

Here is the ticket:
{{ticket}}

- Allowed categories are: billing, bug, security, feature
- Allowed priority values are: low, medium, high
- Allowed categories are: billing, bug, security, feature
- Please make sure that you include a short summary field

At this point in time, please do not include any markdown code fences like \`\`\`json.
Be sure to keep the summary clear and concise.


For the purpose of debugging, preserve \`customer_id\` if present. Thank you very much in advance for your help!`;

const PHRASE_REPLACEMENTS = [
  [/\bin order to\b/gi, 'to'],
  [/\bdue to the fact that\b/gi, 'because'],
  [/\bat this point in time\b/gi, 'now'],
  [/\bfor the purpose of\b/gi, 'for'],
  [/\ba large number of\b/gi, 'many'],
  [/\bwith regard to\b/gi, 'regarding'],
  [/\bwith respect to\b/gi, 'regarding'],
  [/\btake into account\b/gi, 'consider'],
  [/\bhas the ability to\b/gi, 'can'],
  [/\bare able to\b/gi, 'can'],
  [/\bmake a decision\b/gi, 'decide'],
  [/\bis going to be\b/gi, 'will be'],
  [/\bin the event that\b/gi, 'if'],
  [/\bprior to\b/gi, 'before'],
  [/\bsubsequent to\b/gi, 'after'],
  [/\bin addition to\b/gi, 'besides'],
  [/\bat all times\b/gi, 'always'],
];

const FILLER_REMOVALS = [
  [/\b(?:hello|hi|hey)[!.,]?\s+/gi, ''],
  [/\bthank you(?: very much)?(?: in advance)?(?: for your help)?[!.]*/gi, ''],
  [/\bthanks(?: a lot| so much)?(?: in advance)?[!.]*/gi, ''],
  [/\bplease kindly\s+/gi, ''],
  [/\bcould you(?: please(?: kindly)?)?\s+/gi, ''],
  [/\bcan you(?: please(?: kindly)?)?\s+/gi, ''],
  [/\bi would like you to(?: please)?\s+/gi, ''],
  [/\bi really need you to\s+/gi, ''],
  [/\bas an ai language model,?\s*/gi, ''],
  [/\bplease make sure(?: that)? you\s+/gi, ''],
  [/\bmake sure(?: that)? you\s+/gi, ''],
  [/\bmake sure to\s+/gi, ''],
  [/\bit is important(?: that)? you\s+/gi, ''],
  [/\bit is essential(?: that)? you\s+/gi, ''],
  [/\bbe sure to\s+/gi, ''],
  [/\bfeel free to\s+/gi, ''],
  [/\bdo not hesitate to\s+/gi, ''],
  [/\bkindly\s+/gi, ''],
  [/\bvery helpful and experienced\s+/gi, ''],
  [/\btake a look at\b/gi, 'review'],
];

const AGGRESSIVE_REMOVALS = [
  [/\bplease\s+/gi, ''],
  [/\bvery\s+/gi, ''],
  [/\breally\s+/gi, ''],
  [/\bbasically\s+/gi, ''],
  [/\bactually\s+/gi, ''],
  [/\bsimply\s+/gi, ''],
  [/\bjust\s+/gi, ''],
  [/\bif possible,?\s*/gi, ''],
  [/\bas soon as possible\b/gi, 'ASAP'],
  [/\baccurately\b/gi, ''],
];

function protectSpans(text) {
  const placeholders = [];
  const store = (match) => {
    const token = `__RK_PROT_${placeholders.length}__`;
    placeholders.push(match);
    return token;
  };
  // Protect fenced code blocks, inline code, {{variables}}, and URLs
  let out = String(text || '');
  out = out.replace(/```[\s\S]*?```/g, store);
  out = out.replace(/`[^`\n]+`/g, store);
  out = out.replace(/\{\{\s*[a-zA-Z0-9_.-]+\s*\}\}/g, store);
  out = out.replace(/https?:\/\/\S+/g, store);
  return { text: out, placeholders };
}

function restoreSpans(text, placeholders) {
  return text.replace(/__RK_PROT_(\d+)__/g, (_, idx) => placeholders[Number(idx)] ?? '');
}

function countAndReplace(text, rules) {
  let out = text;
  let count = 0;
  for (const [regex, replacement] of rules) {
    regex.lastIndex = 0;
    out = out.replace(regex, (m) => {
      if (m === replacement) return m;
      count += 1;
      return replacement;
    });
  }
  return { text: out, count };
}

function extractVars(text) {
  const found = new Set();
  const re = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
  let match;
  while ((match = re.exec(String(text || ''))) !== null) found.add(match[1]);
  return Array.from(found);
}

/**
 * Deterministically trims filler, tightens phrasing, deduplicates repeated lines,
 * and compacts whitespace while keeping code blocks, inline code, URLs, and {{variables}} intact.
 */
export function enhancePrompt(rawPrompt = '', options = {}) {
  const {
    preset = 'balanced',
    trimFiller = true,
    compactLines = true,
  } = options;

  const original = String(rawPrompt || '');
  const originalTokens = estimateTokens(original);
  if (!original.trim()) {
    return {
      enhanced: '',
      originalTokens: 0,
      enhancedTokens: 0,
      savedTokens: 0,
      savedPercent: 0,
      appliedChanges: [],
      preservedVars: [],
    };
  }

  const appliedChanges = [];
  const preservedVars = extractVars(original);
  const protectedInput = protectSpans(original);
  let text = protectedInput.text.replace(/\r\n/g, '\n');

  if (trimFiller) {
    const fillerRes = countAndReplace(text, FILLER_REMOVALS);
    text = fillerRes.text;
    if (fillerRes.count > 0) {
      appliedChanges.push({
        rule: 'filler',
        count: fillerRes.count,
        detail: `Removed ${fillerRes.count} filler or politeness phrase(s).`,
      });
    }

    const phraseRes = countAndReplace(text, PHRASE_REPLACEMENTS);
    text = phraseRes.text;
    if (phraseRes.count > 0) {
      appliedChanges.push({
        rule: 'phrasing',
        count: phraseRes.count,
        detail: `Shortened ${phraseRes.count} verbose expression(s).`,
      });
    }

    if (preset === 'aggressive') {
      const aggRes = countAndReplace(text, AGGRESSIVE_REMOVALS);
      text = aggRes.text;
      if (aggRes.count > 0) {
        appliedChanges.push({
          rule: 'aggressive',
          count: aggRes.count,
          detail: `Stripped ${aggRes.count} redundant modifier(s).`,
        });
      }
    }
  }

  if (compactLines) {
    const rawLines = text.split('\n');
    const seenBullets = new Set();
    const kept = [];
    let removedDupes = 0;
    let collapsedSpaces = 0;
    let bulletNormalized = 0;

    for (const line of rawLines) {
      let cleaned = line.replace(/[ \t]+$/g, '');
      const leadMatch = cleaned.match(/^[ \t]*/)?.[0] || '';
      const rest = cleaned.slice(leadMatch.length);
      const squashed = rest.replace(/[ \t]{2,}/g, () => {
        collapsedSpaces += 1;
        return ' ';
      });
      cleaned = `${leadMatch}${squashed}`;

      // Normalize bullet markers
      if (/^[ \t]*[*•][ \t]+/.test(cleaned)) {
        cleaned = cleaned.replace(/^([ \t]*)[*•][ \t]+/, '$1- ');
        bulletNormalized += 1;
      }

      // Remove exact duplicate non-empty bullet/constraint lines
      const trimmed = cleaned.trim();
      if (trimmed.startsWith('- ') && trimmed.length >= 6) {
        const key = trimmed.toLowerCase();
        if (seenBullets.has(key)) {
          removedDupes += 1;
          continue;
        }
        seenBullets.add(key);
      }
      kept.push(cleaned);
    }

    let joined = kept.join('\n');
    const beforeBlank = joined;
    joined = joined.replace(/\n{3,}/g, '\n\n').trim();
    const collapsedBlanks = beforeBlank !== joined ? 1 : 0;

    // Tidy repeated adjacent words (e.g., "senior senior" -> "senior")
    joined = joined.replace(/\b([a-z]+)\s+\1\b/gi, '$1');
    // Tidy sentence start capitalization left lowercase by filler removal
    joined = joined.replace(/(^|\n)([a-z])/g, (_, pre, ch) => `${pre}${ch.toUpperCase()}`);
    // Tidy punctuation gaps such as " ." or " ,"
    joined = joined.replace(/[ \t]+([.,!?;:])/g, '$1');
    text = joined;

    if (removedDupes > 0) {
      appliedChanges.push({ rule: 'dedupe', count: removedDupes, detail: `Removed ${removedDupes} duplicate bullet line(s).` });
    }
    if (bulletNormalized > 0) {
      appliedChanges.push({ rule: 'bullets', count: bulletNormalized, detail: `Normalized ${bulletNormalized} bullet marker(s).` });
    }
    if (collapsedSpaces > 0 || collapsedBlanks > 0) {
      appliedChanges.push({ rule: 'whitespace', count: collapsedSpaces + collapsedBlanks, detail: 'Compacted extra spaces and blank lines.' });
    }
  } else {
    text = text.trim();
  }

  let enhanced = restoreSpans(text, protectedInput.placeholders);

  if (preset === 'structured' && !/^#+\s|\b(?:Role|Task|Output|Constraints):/mi.test(enhanced)) {
    const lines = enhanced.split('\n').filter((l) => l.trim());
    const bullets = lines.filter((l) => l.trim().startsWith('- '));
    const prose = lines.filter((l) => !l.trim().startsWith('- '));
    if (prose.length > 0 && bullets.length > 0) {
      enhanced = `Task:\n${prose.join('\n')}\n\nConstraints:\n${bullets.join('\n')}`;
      appliedChanges.push({ rule: 'structure', count: 1, detail: 'Grouped task prose and constraints into compact labeled sections.' });
    }
  }

  const enhancedTokens = estimateTokens(enhanced);
  const savedTokens = originalTokens - enhancedTokens;
  const savedPercent = originalTokens > 0 ? Math.round((savedTokens / originalTokens) * 100) : 0;

  return {
    enhanced,
    originalTokens,
    enhancedTokens,
    savedTokens,
    savedPercent,
    appliedChanges,
    preservedVars,
  };
}
