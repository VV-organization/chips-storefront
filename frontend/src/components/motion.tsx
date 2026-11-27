'use client';

import { useEffect, type HTMLAttributes, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';

type HeadingProps = HTMLAttributes<HTMLHeadingElement> & { as?: 'h1' | 'h2'; children: ReactNode };

export function MotionHeading({ as: Heading = 'h2', ...props }: HeadingProps) {
  return <Heading {...props} />;
}

export function RevealText({ text }: { text: string }) {
  return <span>{text}</span>;
}

// The first matching group owns the reveal. Its descendants move with it.
const coverage = {
  panel: [
    '.topup-panel form,.category-poster,.product-card,.cart-item,.faq-articles article',
    '.blind-reveal>button,.blind-bundle article,.blind-option,.account-panel,.account-balance',
    '.empty-basket,.empty-state,.choice-options>button',
  ].join(','),
  object: [
    '.hero-object-reveal,.spectrum-object img,.compare-canvas,.slot-object img,.blind-mystery',
    '.inspection-viewport,.detail-visual',
  ].join(','),
  type: 'h1,h2,h3,h4,.price,.order-total,.converter-equation>label,.equation-equals,.footer-intro>p',
  rule: '.blind-track>span,.measure-track,.float-track,.spectrum-foot,.converter-rule,.footer-bottom',
  strip: [
    '.main-nav>a,.header-actions>*,.section-index,.micro-label,.weapon-name,.eyebrow,.topup-title',
    'p:not(.sr-only):not([role]),.button,.text-link,.choice-trigger,.palette-choices,.spectrum-dock',
    '.hero-selector,.hero-bottom,.hero-product-caption,.slot-header,.loadout-budget>label',
    '.budget-status,.catalog-games,.catalog-category-tabs,.catalog-toolbar',
    '.catalog-filters.filters-open,.breadcrumbs,.skin-specs,.payment-row,.detail-image-note',
    '.inspection-top,.inspection-bottom,.inspection-tools,.blind-round-actions,.blind-profile',
    '.blind-presets,.blind-intro-copy>small,.blind-stage-heading>span,.compare-readout dl',
    '.compare-command>span,.compare-delta,.footer-index>a,.footer-logo,.account-sidebar',
    '.account-section-label,.summary-line,.checkout-method,.cart-stage-label',
    '.loadout-budget>.money-input,.blind-budget>div:last-child,.history-empty',
  ].join(','),
} as const;

type Kind = keyof typeof coverage;
type Reveal = { frames: Keyframe[]; duration: number; delay: number };
type Target = { kind: Kind; curtain: boolean; animation?: Animation };

const sweep = [{ clipPath: 'inset(-6px 100% -6px -6px)' }, { clipPath: 'inset(-6px)' }];
const reveals: Record<Kind, Reveal> = {
  panel: { frames: [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }], duration: 850, delay: 100 },
  object: {
    frames: [
      { clipPath: 'inset(0 0 100% 0)', scale: '.96', rotate: '-1.5deg' },
      { clipPath: 'inset(-12px)', scale: '1', rotate: '0deg' },
    ],
    duration: 1050, delay: 120,
  },
  type: {
    frames: [
      { clipPath: 'inset(100% -10px -10px)', translate: '0 .65em' },
      { clipPath: 'inset(-10px)', translate: '0 0' },
    ],
    duration: 820, delay: 45,
  },
  rule: { frames: sweep, duration: 750, delay: 0 },
  strip: { frames: sweep, duration: 640, delay: 95 },
};

const kinds = Object.keys(coverage) as Kind[];
const candidates = Object.values(coverage).join(',');
const scope = '#main,.site-header,.site-footer,dialog[open]';
const omitted = '.sr-only,[role="status"],.cart-notice,.brand-intro,[data-motion-pending]';
const introScope = '.hero,.site-header';
const enteredHeader = new WeakSet<Element>();
const curtainFrames = [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }];

function prepareCurtain(element: HTMLElement) {
  element.dataset.motionCurtain = '';
  if (getComputedStyle(element).position === 'static') element.dataset.motionPosition = 'relative';
  for (let layer: Element | null = element; layer; layer = layer.parentElement) {
    const color = getComputedStyle(layer).backgroundColor;
    if (color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)') {
      element.style.setProperty('--motion-cover', color);
      break;
    }
  }
}

function mountPageMotion() {
  if (!document.querySelector('#main')) return;
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const targets = new Map<HTMLElement, Target>();
  const listeners = new AbortController();
  let frame = 0;

  const visibility = new IntersectionObserver(entries => {
    const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) =>
      a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left);
    visible.forEach((entry, index) => play(entry.target as HTMLElement, index));
  }, { threshold: 0.06, rootMargin: '0px 0px -24px 0px' });

  function finish(element: HTMLElement) {
    const target = targets.get(element);
    if (!target) return;
    visibility.unobserve(element);
    target.animation?.cancel();
    delete target.animation;
    element.dataset.motionState = 'done';
    if (element.closest('.site-header')) enteredHeader.add(element);
  }

  function queue(element: HTMLElement, target: Target) {
    target.animation?.cancel();
    delete target.animation;
    element.dataset.motionState = 'waiting';
    visibility.observe(element);
  }

  function play(element: HTMLElement, index = 0) {
    const target = targets.get(element);
    if (!target || element.dataset.motionState !== 'waiting') return;
    if (preference.matches || element.contains(document.activeElement) || element.matches('button:hover,a:hover')) {
      finish(element);
      return;
    }
    if (element.closest(introScope) && document.querySelector('.brand-intro:not([data-state="done"])')) return;

    visibility.unobserve(element);
    element.dataset.motionState = 'running';
    const { frames, delay, duration } = reveals[target.kind];
    try {
      const animation = element.animate(target.curtain ? curtainFrames : frames, {
        duration, delay: delay + Math.min(index * 45, 180), easing: 'cubic-bezier(.22,1,.36,1)', fill: 'both',
        ...(target.curtain ? { pseudoElement: '::after' } : {}),
      });
      target.animation = animation;
      if (target.curtain && (animation.effect as KeyframeEffect | null)?.pseudoElement !== '::after') {
        finish(element);
        return;
      }
      animation.finished.then(() => {
        if (target.animation === animation) finish(element);
      }, () => { /* Canceled on interaction, route change or image replacement. */ });
    } catch {
      finish(element);
    }
  }

  function discover(element: HTMLElement) {
    if (targets.has(element) || enteredHeader.has(element) || !element.closest(scope) || element.closest(omitted)) return;
    if (element.parentElement?.closest(candidates)?.closest(scope) || !element.getClientRects().length) return;

    const kind = kinds.find(key => element.matches(coverage[key]))!;
    const curtain = kind === 'panel' || element.matches('button,a,label') || Boolean(element.querySelector('button,a,input'));
    if (curtain) prepareCurtain(element);
    const target = { kind, curtain };
    targets.set(element, target);
    element.dataset.motionKind = kind;
    if (preference.matches) finish(element);
    else queue(element, target);
  }

  function scan() {
    frame = 0;
    document.querySelectorAll<HTMLElement>(candidates).forEach(discover);
    for (const [element, target] of targets) {
      if (!element.isConnected) {
        target.animation?.cancel();
        visibility.unobserve(element);
        targets.delete(element);
      } else if (element.dataset.motionState === 'waiting' && element.closest(introScope)) {
        // Intersection may have fired while the intro was still covering the hero.
        const { top, bottom } = element.getBoundingClientRect();
        if (bottom > 0 && top < innerHeight) play(element);
      }
    }
  }

  function scheduleScan() {
    if (!frame) frame = requestAnimationFrame(scan);
  }

  const changes = new MutationObserver(mutations => {
    for (const { target: node, attributeName } of mutations) {
      if (!(node instanceof HTMLElement)) continue;
      const target = targets.get(node);
      if (!target) continue;
      if (attributeName === 'class' && node.matches('.catalog-filters')) {
        finish(node);
        if (node.classList.contains('filters-open') && !preference.matches) queue(node, target);
      }
      if (attributeName === 'src' && node instanceof HTMLImageElement && target.kind === 'object' && !preference.matches) {
        queue(node, target);
      }
    }
    scheduleScan();
  });
  changes.observe(document.body, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'open', 'data-state', 'class', 'data-motion-pending'],
  });

  function revealControl(event: Event) {
    const origin = event.target;
    if (!(origin instanceof Element)) return;
    const control = origin.closest('button,a,input,select,textarea');
    for (const element of targets.keys()) {
      if (element.dataset.motionState !== 'done' && (element.contains(origin) || control?.contains(element))) finish(element);
    }
  }

  const { signal } = listeners;
  document.addEventListener('focusin', revealControl, { signal });
  document.addEventListener('pointerdown', revealControl, { passive: true, signal });
  preference.addEventListener('change', () => { if (preference.matches) targets.forEach((_, el) => finish(el)); }, { signal });
  window.addEventListener('resize', scheduleScan, { signal });
  scan();

  return () => {
    listeners.abort();
    cancelAnimationFrame(frame);
    changes.disconnect();
    visibility.disconnect();
    for (const [element, target] of targets) {
      target.animation?.cancel();
      delete element.dataset.motionState;
      delete element.dataset.motionKind;
      delete element.dataset.motionCurtain;
      delete element.dataset.motionPosition;
      element.style.removeProperty('--motion-cover');
    }
    targets.clear();
  };
}

export function PageMotion() {
  const path = usePathname();
  useEffect(mountPageMotion, [path]);
  return null;
}
