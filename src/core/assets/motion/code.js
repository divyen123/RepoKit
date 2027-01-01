import { listenerCode } from './bindings.js';
import { motionCss } from './styles.js';
import { literal } from '../components/markup.js';

const usage = {
  click: 'Set data-play on click. Remove it and reflow before setting it again to replay.',
  pointer: 'Set data-pull and update --pull-x and --pull-y with pointer coordinates from -1 to 1.',
  scroll: 'Set data-in-view when the element intersects the viewport.',
  exit: 'Set data-exiting="true" before removing the element.',
  hover: 'Triggered by hover or keyboard focus.',
  enter: 'Runs on mount.',
};

function standalone(motion, css, listener) {
  const { kind, trigger } = motion;
  const content = kind === 'stagger' ? '<span>One</span><span>Two</span><span>Three</span>' : `<span>${motion.label}</span>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${motion.label} animation</title>
<style>
body { margin: 0; background: #f3f5fa; font: 500 16px system-ui, sans-serif; }
main { display: grid; justify-items: center; align-content: center; min-height: 100vh; gap: 30px; }
.sequence, .sequence span { position: relative; display: inline-flex; align-items: center; gap: 10px; }
.sequence { border: none; padding: 0; cursor: pointer; color: white; background: transparent; border-radius: 16px; font: inherit; }
.sequence span { border-radius: inherit; background: linear-gradient(120deg, #6553ec, #8538c9); padding: 24px; }
${css}
</style>
</head>
<body>
${trigger === 'scroll' ? '<div style="height:105vh;text-align:center;padding:24px">Scroll down to reveal the animation</div>' : ''}
<main>
<button type="button" class="sequence"${kind === 'flip' ? ` data-back="${motion.back.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')}"` : ''}>${content}</button>
${trigger === 'exit' ? '<button type="button" id="exit">Toggle exit</button>' : ''}
</main>${listener || trigger === 'exit' ? `
<script>
const node = document.querySelector('.sequence');
${listener ? listener + '\nbindMotion(node);' : `document.querySelector('#exit').addEventListener('click', () => {
  node.dataset.exiting = String(node.dataset.exiting !== 'true');
});`}
</script>` : ''}
</body>
</html>`;
}

function react(motion, css, listener, tw) {
  const exit = motion.trigger === 'exit', flip = motion.kind === 'flip', stagger = motion.kind === 'stagger';
  const args = ['children', exit && 'exiting = false', flip && `back = ${literal(motion.back)}`, '...props'].filter(Boolean);
  const tag = ['click', 'pointer', 'hover'].includes(motion.trigger) ? 'button' : 'div';
  const classes = tw ? `sequence relative ${stagger ? 'flex items-center gap-3' : 'inline-grid place-items-center'}` : 'sequence';
  const attrs = [tag === 'button' && 'type="button"', `className="${classes}"`, listener && 'ref={bindRef}', exit && 'data-exiting={exiting}', flip && 'data-back={back}'].filter(Boolean);
  return [
    listener && "import { useCallback } from 'react';",
    listener,
    `const styles = \`\n${css}\n\`;`,
    `export function Animated({ ${args.join(', ')} }) {
${listener ? '  const bindRef = useCallback((node) => node ? bindMotion(node) : undefined, []);\n' : ''}  return (
    <>
      <style>{styles}</style>
      <${tag} {...props} ${attrs.join(' ')}>
        ${flip ? '<span>{children}</span>' : '{children}'}
      </${tag}>
    </>
  );
}`,
  ].filter(Boolean).join('\n\n');
}

export function animationCode(motion) {
  const { kind, trigger } = motion;
  const hint = kind === 'stagger' ? ' Use three child elements for the stagger.' : kind === 'flip' ? ' Wrap the front in a span and provide data-back.' : '';
  const css = motionCss(motion, '.sequence', 'sequence-' + kind);
  const base = `.sequence { position: relative; display: ${kind === 'stagger' ? 'flex; gap: 12px' : 'inline-grid'}; }\n`;
  const listener = listenerCode(new Set([trigger]));
  return [
    ['CSS', `/* ${usage[trigger]}${hint} */\n` + base + css],
    ['HTML', standalone(motion, css, listener)],
    ['React', react(motion, base + css, listener, false)],
    ['Tailwind', react(motion, css, listener, true)],
  ];
}
