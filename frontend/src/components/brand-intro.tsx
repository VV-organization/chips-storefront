'use client';

import { useEffect, useRef } from 'react';

const duration = 2400;
const plateEase = 'cubic-bezier(.76,0,.24,1)';
const interruptEvents = ['pointerdown', 'wheel', 'touchstart', 'keydown', 'resize', 'scroll', 'pagehide'] as const;
let introSeen = false;

function box(left: number, top: number, width: number, height: number) {
  return { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` };
}

function animateIntro(root: HTMLElement, logo: HTMLElement, animations: Animation[]) {
  const bounds = logo.getBoundingClientRect();
  const width = Math.min(innerWidth * 0.82, 640);
  const height = width * 0.48;
  const left = (innerWidth - width) / 2;
  const top = (innerHeight - height) / 2;
  const expanded = box(left, top, width, height);
  const collapsed = box(bounds.left - 10, bounds.top - 8, bounds.width + 20, bounds.height + 16);
  const fontSize = `${width * 0.29}px`;
  const logoSize = getComputedStyle(logo).fontSize;
  const timing: KeyframeAnimationOptions = { duration, fill: 'both', easing: 'linear' };
  const plate = root.querySelector<HTMLElement>('.brand-intro-plate')!;
  const word = root.querySelector<HTMLElement>('.brand-intro-word')!;

  animations.push(plate.animate([
    { ...box(left, top + height / 2, width, 2), offset: 0, easing: plateEase },
    { ...expanded, offset: 0.25, easing: plateEase },
    { ...expanded, offset: 0.48, easing: plateEase },
    { ...box(left, top + height * 0.12, width, height * 0.76), offset: 0.64, easing: plateEase },
    { ...collapsed, background: '#000', offset: 0.96 },
    { ...collapsed, background: getComputedStyle(document.body).backgroundColor, offset: 1 },
  ], timing));
  animations.push(word.animate([
    { fontSize, offset: 0 },
    { fontSize, offset: 0.64, easing: plateEase },
    { fontSize: logoSize, offset: 0.96 },
    { fontSize: logoSize, offset: 1 },
  ], timing));
  root.querySelectorAll('.brand-intro-letter').forEach((letter, index) => {
    animations.push(letter.animate([{ transform: 'translateY(115%)' }, { transform: 'translateY(0)' }], {
      duration: 650, delay: 380 + index * 65, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'both',
    }));
  });
}

function mountIntro(root: HTMLElement) {
  const logo = document.querySelector<HTMLElement>('.site-header .wordmark');
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  if (!logo || introSeen || location.hash || scrollY > 24 || preference.matches) {
    root.dataset.state = 'done';
    return;
  }

  const listeners = new AbortController();
  const animations: Animation[] = [];
  let timer: number | undefined;
  const frame = requestAnimationFrame(() => {
    introSeen = true;
    root.dataset.state = 'playing';
    root.dataset.playing = '';
    document.body.dataset.brandIntro = '';
    try {
      animateIntro(root, logo, animations);
      timer = window.setTimeout(finish, duration);
    } catch {
      finish();
    }
  });

  function release() {
    listeners.abort();
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    for (const animation of animations.splice(0)) animation.cancel();
    delete document.body.dataset.brandIntro;
    delete root.dataset.playing;
  }

  function finish() {
    introSeen = true;
    release();
    root.dataset.state = 'done';
  }

  for (const event of interruptEvents) window.addEventListener(event, finish, { passive: true, signal: listeners.signal });
  preference.addEventListener('change', finish, { signal: listeners.signal });
  return () => {
    release();
    root.dataset.state = 'pending';
  };
}

export function BrandIntro() {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (container.current) return mountIntro(container.current);
  }, []);

  return (
    <div ref={container} className="brand-intro" data-state="pending" aria-hidden="true">
      <div className="brand-intro-plate">
        <div className="brand-intro-word">
          {Array.from('chips/', letter => <span className="brand-intro-letter" key={letter}>{letter}</span>)}
        </div>
      </div>
    </div>
  );
}
