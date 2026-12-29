/** What people call the elements of a page. */
export const KINDS = {
  button: 'Button', a: 'Link', input: 'Field', select: 'Menu', textarea: 'Text field', img: 'Picture', svg: 'Drawing', nav: 'Navigation', header: 'Header', footer: 'Footer', main: 'Main part', aside: 'Side part',
  section: 'Section', article: 'Card', form: 'Form', table: 'Table', ul: 'List', ol: 'List', li: 'List item', label: 'Label', p: 'Paragraph', h1: 'Title', h2: 'Heading', h3: 'Heading', h4: 'Heading',
  body: 'Page', video: 'Video', canvas: 'Drawing', hr: 'Divider', blockquote: 'Quote', details: 'Question',
};

/** A CSS selector for people to read. Of a long list it gives the first name and how many follow. */
export function shortSelector(selector, most = 26) {
  if (selector.length <= most) return selector;
  const names = selector.includes('(') ? [selector] : selector.split(','), first = names[0].length > most ? `${names[0].slice(0, most - 1)}…` : names[0];
  return names.length > 1 ? `${first} and ${names.length - 1} more` : first;
}
