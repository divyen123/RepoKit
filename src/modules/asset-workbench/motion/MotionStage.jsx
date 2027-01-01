import { ArrowDown, ArrowUpRight, Check, Layers, Moon, Sparkles, Sun, Zap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { motionCss } from '../../../core/assets/motion/styles.js';

const tips = {
  enter: 'Plays when the component appears',
  hover: 'Hover or focus the sample',
  click: 'Click the sample or press Enter',
  scroll: 'Scroll down to reveal the sample',
  pointer: 'Move the pointer across the button',
  exit: 'Click to preview the exit',
};

function Sample({ kind }) {
  if (kind === 'stagger') return [Layers, Zap, Sparkles].map((Icon, i) => <span key={i}><Icon aria-hidden="true" /></span>);
  if (kind === 'flip') return <span><Layers aria-hidden="true" /><strong>Flip card</strong><small>Click to turn over</small></span>;
  return <span>{kind === 'pop' ? <Check /> : <Zap />} {kind === 'magnet' ? 'Follow me' : 'Get started'} <ArrowUpRight /></span>;
}

export default function MotionStage({ motion, seekTime, active, play, reset, reduced }) {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  const viewport = useRef(null), subject = useRef(null);
  const { kind, trigger } = motion;
  const scroll = trigger === 'scroll', hover = trigger === 'hover', pointer = trigger === 'pointer';
  const seeking = seekTime != null;
  useEffect(() => {
    const view = viewport.current;
    if (scroll && seeking && view.scrollTop < view.clientHeight / 2) view.scrollTop = view.scrollHeight;
  }, [scroll, seeking]);
  useEffect(() => {
    if (!active || !scroll || reduced) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) reset();
      else if (!entry.target.hasAttribute('data-seeking')) play();
    }, { root: viewport.current, threshold: 0.5 });
    observer.observe(subject.current);
    return () => observer.disconnect();
  }, [scroll, active, reduced, play, reset]);
  function move(e) {
    if (!pointer || reduced) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width, y = (e.clientY - box.top) / box.height;
    subject.current.style.setProperty('--pull-x', String(2 * x - 1));
    subject.current.style.setProperty('--pull-y', String(2 * y - 1));
  }
  function enter() {
    if ((hover || pointer) && !reduced) play();
  }
  function leave() {
    if (hover || pointer) {
      reset();
      subject.current.style.removeProperty('--pull-x');
      subject.current.style.removeProperty('--pull-y');
    }
  }
  return (
    <div className="rk-motion-stage" data-dark={dark}>
      <style>{motionCss(motion, '.rk-motion-subject', 'rk-designer-play', { preview: true })}</style>
      <header><h3>Motion Designer</h3>
        <button type="button" className="rk-ws-icon-btn" aria-label="Dark motion preview" aria-pressed={dark}
          onClick={() => setDark(!dark)}>{dark ? <Sun /> : <Moon />}</button>
      </header>
      <div className="rk-motion-viewport" ref={viewport} data-scroll={scroll} tabIndex={scroll ? 0 : undefined}>
        {scroll && <div className="rk-motion-lead">
          <button type="button" className="rk-dna-button" onClick={() => viewport.current.scrollTo({ top: viewport.current.scrollHeight, behavior: reduced ? 'instant' : 'smooth' })}>
            Scroll to preview <ArrowDown />
          </button>
        </div>}
        <div className="rk-motion-scene">
          <div className="rk-motion-hit" onPointerEnter={enter} onPointerMove={move} onPointerLeave={leave} onPointerCancel={leave}>
            <button type="button" ref={subject} data-kind={kind} data-seeking={seeking || undefined}
              data-back={motion.back} aria-label="Play sample" className="rk-motion-subject"
              style={{ '--seek': `${seekTime ?? 0}ms` }} onClick={() => play()}
              onFocus={hover ? enter : undefined} onBlur={hover ? leave : undefined}>
              <Sample kind={kind} />
            </button>
          </div>
        </div>
      </div>
      <small>{reduced ? 'Reduced motion is on. Play or scrub to preview.' : tips[trigger]}</small>
    </div>
  );
}
