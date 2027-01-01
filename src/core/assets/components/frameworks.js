import { STATES } from './catalog.js';
import { componentName, hasAction } from './design.js';
import { literal } from './markup.js';
import { listenerCode, motionTriggers } from '../motion/bindings.js';
import { tokenCss } from '../tokens/export.js';

function indent(text, count) {
  return text.split('\n').map((line) => line && ' '.repeat(count) + line).join('\n');
}

function handlers(type, ts) {
  const keyboard = ts ? ': KeyboardEvent<HTMLButtonElement>' : '';
  if (type === 'tabs') return `function navigate(event${keyboard}) {
  const tabs = Array.from(event.currentTarget.parentElement${ts ? '!' : ''}.querySelectorAll('button'));
  const at = tabs.indexOf(event.currentTarget);
  const keys${ts ? ': Record<string, number>' : ''} = {
    ArrowLeft: at - 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: tabs.length - 1,
  };
  if (!Object.hasOwn(keys, event.key)) return;
  event.preventDefault();
  const next = tabs[(keys[event.key] + tabs.length) % tabs.length];
  next.focus();
  next.click();
}`;
  if (type === 'tooltip') return `function escape(event${keyboard}) {
  if (event.key === 'Escape') event.currentTarget.parentElement?.setAttribute('data-silent', '');
}
function show(event${ts ? ': SyntheticEvent<HTMLButtonElement>' : ''}) {
  event.currentTarget.parentElement?.removeAttribute('data-silent');
}`;
  return '';
}

function nativeScript(design) {
  const { type, base } = design;
  const triggers = motionTriggers(design), listeners = listenerCode(triggers);
  const dismiss = listeners ? 'stopMotion(); root.remove();' : 'root.remove();';
  const code = {
    tabs: `const tabs = root.querySelectorAll('[role="tab"]');
const panels = root.querySelectorAll('[role="tabpanel"]');
tabs.forEach((tab, index) => {
  tab.addEventListener('keydown', navigate);
  tab.addEventListener('click', () => {
    tabs.forEach((button, i) => {
      button.setAttribute('aria-selected', String(i === index));
      button.tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    });
  });
});`,
    tooltip: `const trigger = root.querySelector('.trigger');
trigger.addEventListener('keydown', escape);
trigger.addEventListener('focus', show);
trigger.addEventListener('pointerenter', show);`,
    toast: `root.querySelector('.dismiss').addEventListener('click', () => {
  ${base.seconds ? 'clearTimeout(timer);\n  ' : ''}${dismiss}
});`,
  }[type];
  return `const root = document.currentScript.previousElementSibling;${base.seconds ? '\nlet timer;' : ''}
${listeners ? listeners + '\nconst stopMotion = bindMotion(root);' : ''}
${triggers.has('exit') ? `document.querySelector('[data-preview-exit]').addEventListener('click', () => {
  root.dataset.exiting = String(root.dataset.exiting !== 'true');
});` : ''}
function updateState() {
  const state = root.dataset.state;
  const blocked = state === 'loading' || state === 'disabled';
  root.setAttribute('aria-disabled', String(blocked));
  root.setAttribute('aria-busy', String(state === 'loading'));${base.seconds ? `
  clearTimeout(timer);
  if (!blocked) timer = setTimeout(() => { ${dismiss} }, ${base.seconds * 1000});` : ''}
  root.querySelectorAll('input, button').forEach(el => { el.disabled = blocked; });${type === 'button' ? '\n  root.disabled = blocked;' : ''}${type === 'accordion' ? '\n  root.inert = blocked;' : ''}${type === 'input' ? "\n  root.querySelector('input').setAttribute('aria-invalid', String(state === 'error'));" : ''}
}
updateState();
new MutationObserver(updateState).observe(root, { attributes: true, attributeFilter: ['data-state'] });
${handlers(type, false)}
${code || ''}
${hasAction(design) ? `root.addEventListener('click', event => {
  if (event.target.closest('[data-action]')) root.dispatchEvent(new CustomEvent('action', { bubbles: true }));
});` : ''}`;
}

export function htmlFile(design, markup, css) {
  return `<!doctype html>
<html lang="en"${design.tokens ? ` data-theme="${design.mode}"` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${componentName(design)}</title>
<style>
${design.tokens ? tokenCss(design.tokens) : ''}body { margin: 0; padding: 20px; min-height: 100vh; box-sizing: border-box; display: grid; grid-template-columns: minmax(0, 1fr); place-items: center; background: ${design.tokens ? `var(--${design.tokens.prefix}-color-page)` : '#f5f7fb'}; }
${css}
</style>
</head>
<body>
${motionTriggers(design).has('exit') ? '<button type="button" data-preview-exit>Toggle exit</button>' : ''}
${markup}
<script>
(() => {
${indent(nativeScript(design), 2)}
})();
</script>
</body>
</html>`;
}

const propsFor = ({ base }) => Object.fromEntries(Object.entries({
  label: base.label, detail: base.detail, action: base.action, name: base.fieldName, state: 'default',
}).filter(([, value]) => value != null));

export function reactFile(design, markup, css, ts) {
  const { type, base } = design, props = propsFor(design);
  const triggers = motionTriggers(design), listeners = listenerCode(triggers, ts);
  const toast = type === 'toast', tabs = type === 'tabs', tip = type === 'tooltip';
  const imports = [
    ...(listeners ? ['useCallback'] : []),
    ...(ts && base.fieldName != null ? ['type ChangeEventHandler'] : []),
    ...((tabs || tip) ? ['useId'] : []), ...((tabs || toast) ? ['useState'] : []),
    ...(toast && base.seconds ? ['useEffect'] : []),
    ...(ts && (tabs || tip) ? ['type KeyboardEvent'] : []), ...(ts && tip ? ['type SyntheticEvent'] : []),
  ];
  const types = Object.keys(props).map((key) => `  ${key}?: ${key === 'state' ? STATES.map(literal).join(' | ') : 'string'};`);
  const params = Object.entries(props).map(([key, value]) => `${key} = ${literal(value)}`);
  if (triggers.has('exit')) { params.push('exiting = false'); types.push('  exiting?: boolean;'); }
  if (hasAction(design)) { params.push('onAction'); types.push('  onAction?: () => void;'); }
  if (base.fieldName != null) {
    params.push('onChange');
    types.push('  onChange?: ChangeEventHandler<HTMLInputElement>;');
  }
  const setup = [
    listeners && `const motionRef = useCallback((node${ts ? ': HTMLElement | null' : ''}) => node ? bindMotion(node) : undefined, []);`,
    "const blocked = state === 'disabled' || state === 'loading';",
    "const busy = state === 'loading';",
    type === 'input' && "const invalid = state === 'error';",
    (tabs || tip) && 'const uid = useId();',
    tabs && 'const [selected, setSelected] = useState(0);',
    toast && 'const [gone, setGone] = useState(false);',
    toast && 'const dismiss = () => setGone(true);',
    toast && base.seconds > 0 && `useEffect(() => {
  if (gone || blocked) return;
  const timer = setTimeout(() => setGone(true), ${base.seconds * 1000});
  return () => clearTimeout(timer);
}, [gone, blocked]);`,
    toast && 'if (gone) return null;',
  ].filter(Boolean).join('\n');
  return [
    imports.length && `import { ${imports.join(', ')} } from 'react';`,
    ts && `type Props = {\n${types.join('\n')}\n};`,
    handlers(type, ts),
    listeners,
    `const styles = \`\n${css}\n\`;`,
    `export function ${componentName(design)}({
${indent(params.join(',\n'), 2)}
}${ts ? ': Props' : ''}) {
${indent(setup, 2)}
  return (
    <>
      <style>{styles}</style>
${indent(markup, 6)}
    </>
  );
}`,
  ].filter(Boolean).join('\n\n');
}

export function vueFile(design, markup, css) {
  const { type, base } = design, toast = type === 'toast', tabs = type === 'tabs', tip = type === 'tooltip';
  const triggers = motionTriggers(design), listeners = listenerCode(triggers);
  const imports = ['computed', ...((tabs || tip) ? ['useId'] : []), ...((tabs || toast || listeners) ? ['ref'] : []), ...((listeners || (toast && base.seconds)) ? ['watchEffect'] : [])];
  const props = Object.entries(propsFor(design)).map(([key, value]) => `  ${key}: { type: String, default: ${literal(value)} },`);
  if (triggers.has('exit')) props.push('  exiting: Boolean,');
  const setup = [
    `import { ${imports.join(', ')} } from 'vue';`,
    `const props = defineProps({\n${props.join('\n')}\n});`,
    listeners,
    listeners && `const motionRef = ref(null);
watchEffect((cleanup) => {
  if (motionRef.value) cleanup(bindMotion(motionRef.value));
});`,
    hasAction(design) && "const emit = defineEmits(['action']);",
    base.fieldName != null && "const emit = defineEmits(['change']);",
    "const blocked = computed(() => ['disabled', 'loading'].includes(props.state));",
    "const busy = computed(() => props.state === 'loading');",
    type === 'input' && "const invalid = computed(() => props.state === 'error');",
    (tabs || tip) && 'const uid = useId();',
    tabs && 'const selected = ref(0);',
    handlers(type, false),
    toast && 'const gone = ref(false);\nfunction dismiss() { gone.value = true; }',
    toast && base.seconds > 0 && `watchEffect((cleanup) => {
  if (gone.value || blocked.value) return;
  const timer = setTimeout(dismiss, ${base.seconds * 1000});
  cleanup(() => clearTimeout(timer));
});`,
  ].filter(Boolean);
  return `<script setup>
${setup.join('\n')}
</script>

<template>
${indent(markup, 2)}
</template>

<style>
${css}
</style>`;
}
