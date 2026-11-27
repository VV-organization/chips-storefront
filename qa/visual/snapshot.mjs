// Executed inside Chromium. Each CSS vector uses the same sorted property dictionary.
// Store sparse deltas against the first style, preserving added/removed custom properties.
export function snapshot(rules) {
  const base = {},
    styles = [],
    unique = new Map(),
    nodes = {};
  const order = {},
    keys = new Map(),
    ignored = 'script,style,link,meta,title,noscript,next-route-announcer';
  function styleId(el, pseudo) {
    const style = getComputedStyle(el, pseudo);
    const delta = {},
      seen = new Set();
    for (let i = 0; i < style.length; i++) {
      const key = style[i];
      seen.add(key);
      let value = style.getPropertyValue(key);
      if (value.includes(location.origin)) value = value.replaceAll(location.origin, '<origin>');
      if (!styles.length) base[key] = value;
      if (base[key] !== value) delta[key] = value;
    }
    // Base custom properties can be unset on a pseudo-element.
    for (const name of Object.keys(base)) if (!seen.has(name)) delta[name] = null;
    const signature = JSON.stringify(delta);
    if (!unique.has(signature)) {
      unique.set(signature, styles.length);
      styles.push(delta);
    }
    return unique.get(signature);
  }
  const all = [document.documentElement, ...document.body.querySelectorAll('*')];
  all.splice(1, 0, document.body);
  const counts = new Map();
  for (const el of all) {
    if (el.closest(ignored)) continue;
    const parent = keys.get(el.parentElement) ?? '';
    const tag = el.localName;
    let part = tag;
    if (el.id && !/^[:_«]/.test(el.id)) part += '#' + el.id;
    else if (el.matches('.main-nav > a,.footer-index > a')) part += '[' + el.getAttribute('href') + ']';
    else if (el.matches('.account-tab-content > section')) part += '.' + [...el.classList].sort().join('.');
    else if (el.matches('.home > section')) part += '.' + el.classList[0];
    else if (
      el.parentElement?.matches('.order-summary,.topup-form-body,.home,.site-header') &&
      el.classList.length
    )
      part += '.' + el.classList[0];
    const keyBase = parent + '/' + part;
    const idx = (counts.get(keyBase) ?? 0) + 1;
    counts.set(keyBase, idx);
    const key = keyBase + '[' + idx + ']';
    keys.set(el, key);
    (order[parent] ??= []).push(key);
    const rect = el.getBoundingClientRect();
    const box = [rect.x, rect.y, rect.width, rect.height];
    const pseudos = {
      '': styleId(el, null),
      '::before': styleId(el, '::before'),
      '::after': styleId(el, '::after'),
    };
    if (el.matches('dialog')) pseudos['::backdrop'] = styleId(el, '::backdrop');
    if (el.matches('input[placeholder],textarea[placeholder]'))
      pseudos['::placeholder'] = styleId(el, '::placeholder');
    if (el.matches('li,summary') || getComputedStyle(el).display === 'list-item')
      pseudos['::marker'] = styleId(el, '::marker');
    const tags = rules.filter((rule) => el.matches(rule.selector)).map((rule) => rule.id);
    const own = Array.from(el.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent)
      .join('')
      .trim();
    const state = {};
    if (el.matches('input,select,textarea')) state.value = el.value;
    if (el.matches('input[type=radio],input[type=checkbox]')) state.checked = el.checked;
    if (el === document.activeElement) state.focused = true;
    for (const attr of [
      'disabled',
      'open',
      'aria-pressed',
      'aria-expanded',
      'data-motion-state',
      'data-motion-kind',
      'data-state',
    ])
      if (el.hasAttribute(attr)) state[attr] = el.getAttribute(attr);
    nodes[key] = {
      tag,
      cls: el.getAttribute('class') ?? '',
      own,
      state,
      box,
      pseudos,
      tags,
      ...(tags.length ? { text: el.textContent.trim() } : {}),
    };
  }
  const animations = document.getAnimations().map((animation) => {
    const effect = animation.effect;
    return {
      key: keys.get(effect?.target),
      pseudo: effect?.pseudoElement,
      name: animation.animationName ?? animation.transitionProperty ?? 'WAAPI',
      timing: effect.getTiming(),
      frames: effect.getKeyframes(),
    };
  });
  return { nodes, order, styles, base, animations, scroll: [scrollX, scrollY] };
}
