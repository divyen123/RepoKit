export const LOCALES = {
  original: 'Original text',
  longer: 'Longer translations',
  arabic: 'Arabic · right to left',
  username: 'Long usernames',
  unbroken: 'Unbroken text',
};

export const ORIGINAL = { mode: 'original', amount: 50 };
export const sampleName = ({ mode, amount }) => LOCALES[mode] + (mode === 'longer' ? ` (+${amount}%)` : mode === 'username' || mode === 'unbroken' ? ` (${amount} characters)` : '');

const NAME = '@alexandra_montgomery_santos_rossi';
const ARABIC = 'نص تجريبي لمعاينة التصميم';
const TOKEN = 'OrderReference0123456789';

// Deterministic samples for geometry checks. Preserve indentation and whitespace outside labels.
export function sampleText(text, mode, amount) {
  const value = text.trim();
  if (mode === 'original' || !value || !/\p{L}/u.test(value)) return text;
  const size = Math.min(200, Math.max(1, Number(amount) || 50));
  let sample;
  if (mode === 'longer') {
    const extra = Math.min(500, Math.max(3, Math.ceil(value.length * size / 100)));
    sample = value + ' ' + 'extended text '.repeat(Math.ceil(extra / 14)).slice(0, extra).trim();
  } else if (mode === 'arabic') {
    sample = Array(Math.min(10, Math.ceil(value.length / ARABIC.length))).fill(ARABIC).join(' ');
  } else if (mode === 'username') {
    if (value.length > 80) return text;
    sample = NAME + '_developer'.repeat(Math.ceil(size / 10)).slice(0, Math.max(0, size - NAME.length));
    sample = sample.slice(0, size);
  } else if (mode === 'unbroken') {
    sample = TOKEN.repeat(Math.ceil(size / TOKEN.length)).slice(0, size);
  } else return text;
  return text.slice(0, text.indexOf(value)) + sample + text.slice(text.indexOf(value) + value.length);
}
