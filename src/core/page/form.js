import { box, element } from './tree.js';

// Forms: a field for every column of a table, with the right kind of input and the limits of the database.

export const readable = (name) => { const words = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/_+/g, ' ').trim().toLowerCase().replace(/\bid$/, '').trim() || name; return words[0].toUpperCase() + words.slice(1); };
const EMAIL = /e-?mail/i, PHONE = /phone|mobile|tel$/i, LINK = /url|website|link/i, SECRET = /password/i;
/** Many databases store every text without a limit, so only names that promise a long text get a big field. */
const LONG = /descr|body|content|note|message|comment|about|bio|summary|prompt|template|wish|remark|reason|answer|question|text$|html|json/i;
const PLAIN = { padding: '8px 10px', border: '1px solid currentColor', 'border-radius': '6px' };

function input(field, look) {
  const attrs = { name: field.name, ...(field.isRequired ? { required: '' } : {}) }, styled = (name) => (look[name] ? { class: look[name] } : {}), own = { style: look.input || look.label ? {} : PLAIN }, isLong = field.kind === 'long' && (field.max > 200 || LONG.test(field.name));
  if (field.kind === 'choice') return element('select', { ...styled('select'), ...attrs }, field.values.map((value) => element('option', { value }, [readable(String(value))])), own);
  if (isLong) return element('textarea', { ...styled('textarea'), rows: '4', ...attrs, ...(field.max ? { maxlength: String(field.max) } : {}) }, [], own);
  if (field.kind === 'yesno') return element('input', { type: 'checkbox', name: field.name });
  const type = field.kind === 'number' ? 'number' : { date: 'date', moment: 'datetime-local', time: 'time' }[field.kind] || (SECRET.test(field.name) ? 'password' : EMAIL.test(field.name) ? 'email' : PHONE.test(field.name) ? 'tel' : LINK.test(field.name) ? 'url' : 'text');
  return element('input', { type, ...styled('input'), ...attrs, ...(field.max && /text|long/.test(field.kind) ? { maxlength: String(field.max) } : {}), ...(field.min !== null ? { min: String(field.min) } : {}), ...(field.most !== null ? { max: String(field.most) } : {}) }, [], own);
}

/** A field with its label. `look` has the class names of the project's own field, label, inputs and button, `owner` keeps its id apart from others. */
export function labelled(field, look = {}, owner = 'new') {
  const control = input(field, look), label = field.label || readable(field.name);
  if (field.kind === 'yesno') return element('label', {}, [control, ` ${label}`], { style: { display: 'flex', 'align-items': 'center', gap: '8px' } });
  if (look.isInside !== false) return element('label', look.label ? { class: look.label } : {}, [label, control], { style: look.label ? { ...look.labelStyle } : { display: 'grid', gap: '4px' } });
  const id = `${owner}-${field.name}`.replace(/_/g, '-');
  control.attrs = { id, ...control.attrs };
  return box('column', [element('label', { for: id, ...(look.label ? { class: look.label } : {}) }, [label]), control], { name: 'Field', style: { gap: '4px' } });
}
export const form = (children, { style, ...more } = {}) => box('column', children, { tag: 'form', name: 'Form', style: { 'max-width': '480px', ...style }, ...more });

/** Columns the database fills by itself are left out. `button` makes the one that sends the form. */
export function formFor(table, look = {}, button = (words, type) => element('button', { type, ...(look.button ? { class: look.button } : {}) }, [words])) {
  const fields = table.fields.filter((field) => !field.isAuto).map((field) => labelled(field, look, table.name));
  return form([...fields, button('Save', 'submit')]);
}
