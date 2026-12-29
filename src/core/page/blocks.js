import { colorText, contrast, inkFor } from './contrast.js';
import { form, formFor, labelled } from './form.js';
import { box, coreOf, element, fresh, isShell, section, textIn, VOID } from './tree.js';

// Parts and whole sections that every page needs. They look like the parts of the page that is open. What that page does not have gets a plain look.

const LINE = '1px solid color-mix(in srgb, currentColor 20%, transparent)';
const PLAIN = {
  h1: { 'font-size': '40px', 'line-height': '1.15', 'font-weight': '700', margin: '0' }, h2: { 'font-size': '26px', 'line-height': '1.25', 'font-weight': '650', margin: '0' }, h3: { 'font-size': '18px', 'line-height': '1.35', 'font-weight': '650', margin: '0' },
  p: { margin: '0', 'line-height': '1.6' }, button: { width: 'auto', padding: '10px 18px', border: '0', 'border-radius': '8px', background: '#2457d6', color: '#fff', font: 'inherit', 'font-weight': '600', cursor: 'pointer' },
  quiet: { width: 'auto', padding: '9px 17px', border: LINE, 'border-radius': '8px', background: 'transparent', color: 'inherit', font: 'inherit', 'font-weight': '600', cursor: 'pointer' },
  card: { padding: '20px', border: LINE, 'border-radius': '12px' }, cell: { padding: '10px 12px', 'border-bottom': LINE, 'text-align': 'left' }, big: { 'font-size': '36px', 'line-height': '1.1', 'font-weight': '700' },
};
/** Stands where a picture will be. It is part of the code, so nothing has to be loaded for it. */
export const NO_PICTURE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 30'%3E%3Cpath fill='%23888' fill-opacity='.25' d='M0 0h40v30H0z'/%3E%3Cpath fill='%23888' fill-opacity='.5' d='m7 23 9-11 7 8 4-5 7 8z'/%3E%3C/svg%3E";

/** The same part with other words. Drawings, further words and the data behind it belong to the old ones, so they go. */
function reworded(node, words) {
  let isPut = false;
  const walk = (item) => {
    const { 'data-rk-link': _link, title: _title, 'aria-label': _label, ...attrs } = item.attrs;
    if (attrs.href) attrs.href = '#';
    return { ...item, attrs, children: item.children.flatMap((child) => {
      if (typeof child !== 'string') { if (/^(?:svg|img|video|canvas|picture|i|w?br)$/.test(child.tag)) return []; const next = walk(child); return next.children.length || VOID.has(child.tag) ? [next] : []; }
      if (isPut || !child.trim()) return [];
      isPut = true;
      attrs['data-rk-link'] = `new ${item.id}`;
      return [words];
    }) };
  };
  const next = walk(fresh(node));
  return isPut ? next : { ...next, children: [words] };
}
/** A part with more styles of its own. */
const styled = (node, style) => (coreOf(node) === node ? { ...node, style: { ...node.style, ...style } } : { ...node, children: [styled(node.children[0], style)] });
/** The surroundings that give a part its look, with another part in them. */
const inShellOf = (node, part) => (node && isShell(node) && coreOf(node) !== node ? { ...fresh({ ...node, children: [] }), children: [inShellOf(node.children[0], part)] } : part);

/** The words of a part in another colour, wherever they stand in it. */
const inked = (node, color) => ({ ...node, ...(node.children.some((child) => typeof child === 'string' && child.trim()) ? { style: { ...node.style, color } } : {}), children: node.children.map((child) => (typeof child === 'string' ? child : inked(child, color))) });

/**
 * Makes single parts in the look of a page. `parts` and `look` come from collectParts(). Returns kitOn(paper), which gives the parts for a
 * place with that colour behind them, so that nobody gets white words on a white card. Without a colour it is the one of the page.
 */
export function kitFor({ parts = [], look = {} } = {}) {
  const made = new Map(), inks = [look.ink, ...parts.filter(({ group }) => /Texts|Titles/.test(group)).map(({ ink }) => ink)];
  const kitOn = (paper = look.paper || null) => { const key = String(paper); if (!made.has(key)) made.set(key, kitWith(parts, look, paper, paper ? inkFor(paper, inks) : null, kitOn)); return made.get(key); };
  return kitOn;
}

function kitWith(parts, look, paper, ink, kitOn) {
  const isRead = (part) => !paper || !part.ink || contrast(part.ink, part.paper || paper) >= 3;
  /** The parts of a kind, those that can be read here first. */
  const all = (group, test = () => true) => parts.filter((part) => part.group === group && test(coreOf(part.node), part)).sort((a, b) => isRead(b) - isRead(a) || b.count - a.count);
  /** One of the page's own parts with other words, in a colour that can be read. */
  const own = (part, words) => { const next = reworded(part.bare || part.node, words), node = part.isFaint ? styled(next, { opacity: '1' }) : next; return isRead(part) ? node : inked(node, colorText(ink)); };
  /** What only inherits its colour would get the one of the page, also on a card with another background. */
  const plain = (node) => (paper && look.ink && contrast(look.ink, paper) < 4.5 ? { ...node, style: { ...node.style, color: colorText(ink) } } : node);
  const hasWords = (node) => textIn(node).length > 1, stands = (part) => Boolean(part.paper && (!paper || contrast(part.paper, paper) >= 1.25)), isMain = (part) => Boolean(look.button) && coreOf(part.node).attrs.class === look.button;
  // Words that can be pressed but look like all others are no button for a new page.
  const buttons = all('Buttons', hasWords).filter((part) => stands(part) || part.isFramed), main = buttons.toSorted((a, b) => stands(b) - stands(a) || isMain(b) - isMain(a) || isRead(b) - isRead(a))[0], other = buttons.find((part) => part !== main);
  const titled = (tag) => (words) => { const [part] = all('Titles', (node) => node.tag === tag); return part ? own(part, words) : plain(element(tag, {}, [words], { style: PLAIN[tag] })); };
  const pressed = (part, look, isBare) => (words, type = 'button') => {
    if (!part) { const node = element('button', { type }, [words], { style: look }); return isBare ? plain(node) : paper ? { ...node, style: { ...look, background: colorText(ink), color: colorText(contrast(paper, ink) >= 4.5 ? paper : inkFor(ink)) } } : node; }
    // A button can be as wide as the box it was in. In another one it is as wide as its words, and has no space outside.
    const more = { ...(part.isWide ? { width: 'auto' } : {}), ...(part.isTight ? { padding: '10px 18px' } : {}), ...(part.isApart ? { margin: '0' } : {}) }, next = Object.keys(more).length ? styled(own(part, words), more) : own(part, words), core = coreOf(next);
    // A link that looks like a button can't send a form.
    return core.tag === 'a' && type === 'submit' ? inShellOf(next, element('button', { type, ...(core.attrs.class ? { class: core.attrs.class } : {}) }, [words], { style: { border: '0', font: 'inherit', cursor: 'pointer', ...core.style } })) : core.tag === 'button' ? inShellOf(next, { ...core, attrs: { ...core.attrs, type } }) : next;
  };
  const [words] = all('Texts', (node, part) => node.tag === 'p' && part.isBody), [linked] = all('Links', hasWords), [quoted] = all('Texts', (node) => node.tag === 'blockquote'), [card] = all('Cards').toSorted((a, b) => Boolean(a.isTall) - Boolean(b.isTall)), [ownTable] = all('Tables');
  const kit = {
    title: titled('h1'), heading: titled('h2'), small: titled('h3'),
    text: (value, style = {}) => styled(words ? own(words, value) : plain(element('p', {}, [value], { style: PLAIN.p })), style),
    // Next to the only button of a page, a plain one has about its height and its corners.
    button: pressed(main, PLAIN.button), quiet: pressed(other, main && !other ? { ...PLAIN.quiet, padding: '0 18px', 'border-radius': main.corners, 'min-height': `${main.height - 2}px` } : PLAIN.quiet, true),
    /** Both kinds side by side, the lower one as high as the other. */
    pair: (first, second) => [[main, kit.button(first)], [other, kit.quiet(second)]].map(([part, node]) => (main?.height !== other?.height && (!part || part.canGrow) ? styled(node, { 'align-self': 'stretch' }) : node)),
    link: (value) => (linked ? own(linked, value) : plain(element('a', { href: '#' }, [value], { style: { color: 'inherit' } }))),
    picture: (ratio = '4 / 3', style) => element('img', { src: NO_PICTURE, alt: '' }, [], { style: { display: 'block', width: '100%', 'min-width': '0', 'aspect-ratio': ratio, 'object-fit': 'cover', 'border-radius': '8px', ...style } }),
    list: (lines) => plain(element('ul', {}, lines.map((line) => element('li', {}, [line])), { style: { display: 'grid', gap: '6px', margin: '0', padding: '0 0 0 20px', 'list-style': 'disc' } })),
    quote: (value) => (quoted ? own(quoted, value) : plain(element('blockquote', {}, [value], { style: { margin: '0', padding: '4px 0 4px 16px', 'border-left': '3px solid currentColor', 'line-height': '1.6' } }))),
    divider: () => element('hr', {}, [], { style: { width: '100%', height: '1px', margin: '0', border: '0', background: 'currentColor', opacity: '0.15' } }),
    space: () => element('div', { 'aria-hidden': 'true' }, [], { name: 'Space', style: { height: '48px' } }),
    big: (value) => plain(element('strong', {}, [value], { style: PLAIN.big })),
    field: (name, more = {}) => { const node = labelled({ name, kind: 'text', max: null, min: null, most: null, ...more }, look), isDim = paper && look.labelInk && contrast(look.labelInk, paper) < 3; return isDim ? inked(node, colorText(ink)) : look.label ? node : plain(node); },
    form: (table) => formFor(table, look, kit.button),
    /** `fill` gets the kit for what lies in the card and gives its parts. */
    card: (fill = () => [], style = {}) => {
      const core = card && coreOf(card.node), ground = card?.paper || paper, node = box('column', fill(kitOn(ground || undefined)), { name: 'Card', group: 'Cards', style: { gap: '12px', ...(core ? { ...core.style, ...(card.isBare ? { padding: '20px' } : {}), ...(card.isTall ? { 'min-height': '0' } : {}) } : PLAIN.card), ...style }, ...(core?.attrs.class ? { attrs: { class: core.attrs.class } } : {}) });
      const isDim = card && ground && [card.tone, card.paper && look.ink].some((tone) => tone && contrast(tone, ground) < 4.5);
      return inShellOf(card && fresh(card.node), isDim ? { ...node, style: { ...node.style, color: colorText(inkFor(ground, [card.ink, look.ink])) } } : node);
    },
    table: (rows) => {
      const core = ownTable && coreOf(ownTable.node), cell = core ? {} : PLAIN.cell, [head, ...body] = rows;
      const table = element('table', core?.attrs.class ? { class: core.attrs.class } : {}, [
        element('thead', {}, [element('tr', {}, head.map((value) => element('th', {}, [value], { style: cell })))]),
        element('tbody', {}, body.map((row) => element('tr', {}, row.map((value) => element('td', {}, [value], { style: cell }))))),
      ], { style: { width: '100%', 'border-collapse': 'collapse', ...core?.style } });
      // A table can be wider than a phone. Then it scrolls, and not the whole page.
      return element('div', {}, [inShellOf(ownTable && fresh(ownTable.node), ownTable ? table : plain(table))], { name: 'Table', style: { 'overflow-x': 'auto' } });
    },
  };
  // The page's own header and footer, or plain ones.
  const [top] = all('Sections', (node) => node.tag === 'header'), [end] = all('Sections', (node) => node.tag === 'footer');
  kit.header = () => (top ? fresh(top.node) : box('row', [plain(element('strong', {}, ['Your name'])), box('row', ['First', 'Second', 'Third'].map(kit.link)), kit.button('Sign in')], { tag: 'header', name: 'Header', group: 'Sections', style: { 'justify-content': 'space-between', padding: '14px 32px', 'border-bottom': LINE } }));
  kit.footer = () => (end ? fresh(end.node) : box('row', [kit.text('Your name and address'), box('row', ['Contact', 'Privacy'].map(kit.link), { style: { flex: '0 1 auto' } })], { tag: 'footer', name: 'Footer', group: 'Sections', style: { 'justify-content': 'space-between', padding: '20px 32px', 'border-top': LINE } }));
  return kit;
}

/** Boxes that hold other parts: [id, name, hint, make]. Every make(paper) gets the colour behind the place where the part will stand. */
export const boxesOf = (kitOn) => [
  ['row', 'Row', 'Side by side', () => box('row')], ['column', 'Column', 'One below another', () => box('column')],
  ['grid', 'Grid', 'Even columns', () => box('grid')], ['card', 'Card', 'With a border', (paper) => kitOn(paper).card()],
];

/** Single parts: [id, name, make]. */
export const basicsOf = (kitOn) => [
  ['title', 'Title', (paper) => kitOn(paper).title('A new title')], ['heading', 'Heading', (paper) => kitOn(paper).heading('A heading')], ['text', 'Text', (paper) => kitOn(paper).text('Write something here. One or two short sentences are enough.')],
  ['button', 'Button', (paper) => kitOn(paper).button('Button')], ['link', 'Link', (paper) => kitOn(paper).link('A link')], ['picture', 'Picture', (paper) => kitOn(paper).picture()],
  ['field', 'Field', (paper) => kitOn(paper).field('name')], ['long', 'Long text', (paper) => kitOn(paper).field('message', { kind: 'long', max: 500 })], ['menu', 'Menu', (paper) => kitOn(paper).field('choice', { kind: 'choice', values: ['First', 'Second', 'Third'] })],
  ['check', 'Checkbox', (paper) => kitOn(paper).field('agree', { kind: 'yesno', label: 'I agree' })], ['list', 'List', (paper) => kitOn(paper).list(['First point', 'Second point', 'Third point'])], ['quote', 'Quote', (paper) => kitOn(paper).quote('What somebody said about it.')],
  ['table', 'Table', (paper) => kitOn(paper).table([['Name', 'Date', 'Price'], ['First', '1 May', '€20'], ['Second', '2 May', '€35']])], ['divider', 'Divider', (paper) => kitOn(paper).divider()], ['space', 'Space', (paper) => kitOn(paper).space()],
];

const centred = { 'align-items': 'center', 'text-align': 'center' };
/** Whole sections: [id, name, make, kind]. They lie below each other on the page, between its header and its footer. */
export function sectionsOf(kitOn) {
  const three = (make) => box('grid', ['one', 'two', 'three'].map(make)), words = 'One or two sentences about it.';
  const all = (kit) => [
    ['header', 'Header', kit.header, 'page'],
    ['welcome', 'Welcome', () => section([kit.title('Say what you offer'), kit.text('One or two sentences about what people can do here.', { 'max-width': '560px' }), box('row', kit.pair('Start now', 'Read more'), { style: { 'justify-content': 'center' } })], { name: 'Welcome', style: { padding: '72px 32px', ...centred } })],
    ['split', 'Text and picture', () => section([box('row', [box('column', [kit.heading('What makes it good'), kit.text('Two or three sentences that explain the picture beside them.'), kit.button('Read more')], { style: { flex: '1 1 300px' } }), kit.picture('4 / 3', { flex: '1 1 300px' })], { style: { gap: '40px' } })], { name: 'Text and picture' })],
    ['cards', 'Three cards', () => section([kit.heading('What you get'), three((name) => kit.card((on) => [on.small(`Point ${name}`), on.text(words)]))], { name: 'Three cards' })],
    ['steps', 'Steps', () => section([kit.heading('How it works'), three((name, i) => box('column', [kit.big(String(i + 1)), kit.small(`Step ${name}`), kit.text(words)], { style: { gap: '8px' } }))], { name: 'Steps' })],
    ['numbers', 'Numbers', () => section([three((name, i) => box('column', [kit.big(['24', '1,200', '98%'][i]), kit.text('What this number counts')], { style: { gap: '4px' } }))], { name: 'Numbers' })],
    ['prices', 'Prices', () => section([kit.heading('Prices'), three((name, i) => kit.card((on) => [on.small(['Small', 'Middle', 'Large'][i]), on.big(['€0', '€12', '€30'][i]), on.list(['First point', 'Second point']), on.button('Choose')]))], { name: 'Prices' })],
    ['questions', 'Questions', () => section([kit.heading('Questions'), ...['How does it start?', 'What does it cost?', 'How do I stop?'].map((ask, i) => element('details', i ? {} : { open: '' }, [element('summary', {}, [ask], { style: { 'font-weight': '600', cursor: 'pointer' } }), kit.text('The answer in one or two sentences.', { margin: '8px 0 0' })], { style: { padding: '12px 0', 'border-bottom': LINE } }))], { name: 'Questions' })],
    ['pictures', 'Pictures', () => section([kit.heading('Pictures'), box('grid', Array.from({ length: 6 }, () => kit.picture('1 / 1')), { style: { 'grid-template-columns': 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))' } })], { name: 'Pictures' })],
    ['list', 'List', () => section([kit.heading('All entries'), ...['First entry', 'Second entry', 'Third entry'].map((name) => box('row', [box('column', [kit.small(name), kit.text(words)], { style: { gap: '4px', flex: '1 1 240px' } }), kit.quiet('Open')], { style: { padding: '12px 0', 'border-bottom': LINE } }))], { name: 'List' })],
    ['overview', 'Table', () => section([box('row', [kit.heading('Overview'), kit.button('Add one')], { style: { 'justify-content': 'space-between' } }), kit.table([['Name', 'Changed', 'State'], ['First', 'Today', 'Open'], ['Second', 'Yesterday', 'Done'], ['Third', '1 May', 'Done']])], { name: 'Table' })],
    ['signin', 'Sign in', () => section([kit.card((on) => [form([on.heading('Sign in'), on.field('email', { isRequired: true }), on.field('password', { isRequired: true }), styled(on.button('Sign in', 'submit'), { 'align-self': 'stretch' }), on.link('Forgot your password?')])], { width: '100%', 'max-width': '400px' })], { name: 'Sign in', style: { padding: '64px 32px', 'align-items': 'center' } })],
    ['contact', 'Contact', () => section([box('row', [box('column', [kit.heading('Write to us'), kit.text('Say when people will get an answer.')], { style: { flex: '1 1 260px' } }), form([kit.field('name', { isRequired: true }), kit.field('email', { isRequired: true }), kit.field('message', { kind: 'long', max: 2000, isRequired: true }), kit.button('Send', 'submit')], { style: { flex: '1 1 320px' } })], { style: { gap: '40px', 'align-items': 'flex-start' } })], { name: 'Contact' })],
    ['banner', 'Last word', () => section([box('row', [kit.heading('Ready to start?'), kit.button('Start now')], { style: { 'justify-content': 'space-between' } })], { name: 'Last word', style: { padding: '40px 32px', background: 'color-mix(in srgb, currentColor 7%, transparent)' } })],
    ['two', 'Two columns', () => section([box('row', [box('column'), box('column')], { style: { 'align-items': 'stretch' } })])],
    ['three', 'Three columns', () => section([box('row', [box('column'), box('column'), box('column')], { style: { 'align-items': 'stretch' } })])],
    ['side', 'Side and main', () => section([box('row', [box('column', [], { style: { flex: '1 1 200px' } }), box('column', [], { style: { flex: '4 1 480px' } })], { style: { 'align-items': 'stretch' } })])],
    ['footer', 'Footer', kit.footer, 'page'],
  ];
  return all(kitOn()).map(([id, name, , kind], i) => [id, name, (paper) => all(kitOn(paper))[i][2](), kind]);
}

/** Whole pages to begin with: [name, ids of sections]. */
export const STARTS = [['Start page', ['header', 'welcome', 'cards', 'split', 'banner', 'footer']], ['Sign-in page', ['signin']], ['Overview', ['header', 'numbers', 'overview', 'footer']]];
