import { box, element } from './tree.js';

// A form for a table: one field per column, with the right kind of input and the limits of the database.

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

/** `look` has the class names of the project's own field, label, inputs and button. Columns the database fills by itself are left out. */
export function formFor(table, look = {}) {
  const fields = table.fields.filter((field) => !field.isAuto).map((field) => {
    const control = input(field, look), label = readable(field.name);
    if (field.kind === 'yesno') return element('label', {}, [control, ` ${label}`], { style: { display: 'flex', 'align-items': 'center', gap: '8px' } });
    if (look.isInside !== false) return element('label', look.label ? { class: look.label } : {}, [label, control], look.label ? {} : { style: { display: 'grid', gap: '4px' } });
    const id = `${table.name}-${field.name}`.replace(/_/g, '-');
    control.attrs = { id, ...control.attrs };
    return { ...box('column', [element('label', { for: id, ...(look.label ? { class: look.label } : {}) }, [label]), control]), style: { display: 'flex', 'flex-direction': 'column', gap: '4px' } };
  });
  const form = element('form', {}, [...fields, element('button', { type: 'submit', ...(look.button ? { class: look.button } : {}) }, ['Save'], { style: { 'justify-self': 'start' } })], { box: 'column', style: { display: 'grid', gap: '16px', 'max-width': '480px' } });
  return form;
}
