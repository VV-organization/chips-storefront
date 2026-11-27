// This function runs in each browser. Observe exact, authorized candidate content,
// then reproduce only that content with reference styles/components. No pixel masks,
// copying candidate HTML, classes, inline styles or computed values.
export function approvedControl({ rules, expected, plan }) {
  const mutations = plan ? new MutationObserver(() => {}) : null;
  mutations?.observe(document.body, { childList: true, subtree: true, characterData: true });
  const observed = {},
    q = (selector) => document.querySelector(selector);
  const own = (el) =>
    el &&
    Array.from(el.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.data)
      .join('')
      .trim();
  const normalized = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
  function step(id, eligible, apply) {
    if (!plan) {
      if (eligible) observed[id] = eligible;
      return;
    }
    if (plan[id]) apply(plan[id]);
  }
  function changeText(el, before, after) {
    if (!el || own(el) === after || normalized(own(el)) !== normalized(before)) return;
    const nodes = [...el.childNodes].filter((n) => n.nodeType === 3);
    if (nodes.length) {
      nodes[0].data = after;
      for (const node of nodes.slice(1)) node.remove();
    }
  }
  for (const rule of rules.filter((r) => (r.text || r.toText) && r.id !== 'cart-funds')) {
    for (const [i, el] of document.querySelectorAll(rule.selector).entries()) {
      const after = rule.text?.[1] ?? rule.toText;
      step(rule.id + '-' + i, normalized(own(el)) === normalized(after), () =>
        changeText(el, rule.text?.[0] ?? own(el), after),
      );
    }
  }
  for (const id of ['blind-nav', 'builder-nav', 'converter-subtitle', 'steam-break', 'cart-payment']) {
    const rule = rules.find((r) => r.id === id),
      el = q(rule.selector);
    step(id, !el, () => {
      if (el && normalized(el.textContent) === normalized(rule.removed)) el.remove();
    });
  }
  const blind = q('.home > #blind-choice'),
    categories = q('.home > #categories');
  step('blind-position', categories && categories.nextElementSibling === blind, () => {
    if (categories && blind && categories.nextElementSibling !== blind) categories.after(blind);
  });
  for (const scope of ['#balance', '.account-topup']) {
    const method = q(scope + ' .topup-form-body > .payment-choice');
    const expected = 'Банковская карта или СБП';
    step(
      'balance-method-' + scope,
      method?.localName === 'div' && method.textContent.trim() === expected,
      () => {
        if (method?.localName !== 'fieldset') return;
        const div = document.createElement('div'),
          p = document.createElement('p');
        div.className = 'payment-choice topup-options';
        p.textContent = expected;
        div.append(p);
        method.replaceWith(div);
      },
    );
  }
  const method = q('.cart-page .order-summary > .checkout-method');
  const balance = method?.querySelector('p.fine-print')?.textContent ?? '';
  step(
    'cart-method',
    method?.localName === 'div' &&
      method.firstElementChild?.textContent === 'Оплата с баланса Chips' &&
      balance === expected.balance,
    () => {
      if (method?.localName !== 'fieldset') return;
      const div = document.createElement('div');
      div.className = 'checkout-method';
      const p = document.createElement('p');
      p.textContent = 'Оплата с баланса Chips';
      div.append(p);
      if (expected.balance) {
        const amount = document.createElement('p');
        amount.className = 'fine-print';
        amount.textContent = expected.balance;
        div.append(amount);
      }
      method.replaceWith(div);
    },
  );
  const cta = q('.cart-page .order-summary > .button.primary.full');
  step(
    'cart-funds-link',
    expected.shortfall &&
      cta?.localName === 'a' &&
      cta.textContent.trim() === 'Пополнить баланс' &&
      cta.getAttribute('href') === expected.topupHref,
    () => {
      if (cta?.localName !== 'button' || cta.textContent.trim() !== 'Купить предметы') return;
      const link = document.createElement('a');
      link.className = 'button primary full';
      link.href = expected.topupHref;
      link.textContent = 'Пополнить баланс';
      const arrow = cta.querySelector(':scope > svg');
      if (arrow) link.append(arrow.cloneNode(true));
      cta.replaceWith(link);
    },
  );
  const faq = q('#faq .faq-articles');
  for (const i of [6, 7]) {
    const rule = (id) => rules.find((r) => r.id === id);
    const number = String(i).padStart(2, '0'),
      article = faq?.children[i - 1];
    const h = rule('faq-' + i + '-h3').added,
      p = rule('faq-' + i + '-p').added;
    step('faq-new-' + i, normalized(article?.textContent) === normalized(number + h + p), () => {
      if (!faq || article || faq.children.length !== i - 1) return;
      const a = document.createElement('article'),
        index = document.createElement('span'),
        heading = document.createElement('h3'),
        answer = document.createElement('p');
      index.className = 'micro-label';
      index.textContent = number;
      heading.textContent = h;
      answer.textContent = p;
      if (i === 7) {
        const address = 'support@chipsloot.com',
          link = document.createElement('a');
        link.href = 'mailto:' + address;
        link.textContent = address;
        answer.replaceChildren(p.split(address)[0], link, p.split(address)[1]);
      }
      a.append(index, heading, answer);
      faq.append(a);
    });
  }
  if (!plan) return observed;
  const changed = mutations.takeRecords().length;
  mutations.disconnect();
  return changed;
}
