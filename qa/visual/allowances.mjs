// Rules describe the approved VV-179 edits on their exact DOM owners.
// No selector discards a subtree or waives arbitrary CSS properties.
export const rules = [
  {
    id: 'nav-title',
    selector: '.main-nav > a[href$="/catalog"], .footer-index > a[href$="/catalog"]',
    text: ['Скины', 'Каталог скинов'],
  },
  { id: 'blind-nav', selector: '.main-nav > a[href$="#blind-choice"]', removed: 'Слепой выбор' },
  { id: 'builder-nav', selector: '.main-nav > a[href$="#arsenal"]', removed: 'Конструктор' },
  { id: 'blind-position', selector: '.home > #blind-choice', moveAfter: 'categories' },
  {
    id: 'steam-copy',
    selector: '#steam > p.muted',
    text: ['Зачисление на аккаунт Steam.Комиссия 5% включена в итог.', 'Зачисление на аккаунт Steam.'],
  },
  { id: 'steam-break', selector: '#steam > p.muted > br', removed: '' },
  {
    id: 'steam-cta',
    selector: '#steam .topup-form-action > button',
    text: ['Проверить Steam ID', 'Пополнить Steam'],
  },
  {
    id: 'balance-method',
    selector: ':is(#balance,.account-topup) .payment-choice',
    removed: 'Способ оплатыБанковская картаСБП',
  },
  {
    id: 'balance-method-children',
    selector:
      ':is(#balance,.account-topup) .payment-choice > :is(legend,label), :is(#balance,.account-topup) .payment-choice > label > input',
    removeChildOf: 'balance-method',
  },
  {
    id: 'balance-method-static',
    selector: ':is(#balance,.account-topup) .topup-form-body > :is(p,div)',
    added: 'Банковская карта или СБП',
  },
  {
    id: 'balance-method-label',
    selector: ':is(#balance,.account-topup) .topup-form-body > .payment-choice > p',
    added: 'Банковская карта или СБП',
  },
  {
    id: 'converter-subtitle',
    selector: '.converter-heading > p',
    removed: 'Меняй любую сумму — ответ уже рядом.',
  },
  {
    id: 'cart-method',
    selector: '.cart-page .order-summary > fieldset.checkout-method',
    removed: 'Способ оплатыБаланс ChipsБанковская картаСБП',
  },
  {
    id: 'cart-method-children',
    selector:
      '.order-summary .checkout-method > :is(label,legend), .order-summary .checkout-method > label > input',
    removeChildOf: 'cart-method',
  },
  {
    id: 'cart-method-static',
    selector: '.cart-page .order-summary > .checkout-method > p:first-child',
    added: 'Оплата с баланса Chips',
  },
  { id: 'cart-payment', selector: '.cart-page .order-summary > .payment-row', removed: 'К оплатеКартаСБП' },
  {
    id: 'cart-payment-labels',
    selector: '.cart-page .order-summary > .payment-row > :is(b,span)',
    removeChildOf: 'cart-payment',
  },
  {
    id: 'cart-guest',
    selector: '.cart-page .order-summary > :is(a,button).button',
    text: ['Войти и продолжить', 'Войти через Steam'],
  },
  {
    id: 'cart-funds',
    selector: '.cart-page .order-summary > :is(a,button).button',
    text: ['Купить предметы', 'Пополнить баланс'],
  },
  { id: 'cart-funds-link', selector: '.cart-page .order-summary > a.button', added: 'Пополнить баланс' },
];

const faqs = [
  [
    'Что такое Chips?',
    'Chips — внутренняя валюта магазина, 1 ₽ = 1,7 Chips. Курс фиксированный, у каждого скина показаны обе цены. Минимальное пополнение — 10 ₽ (17 Chips).',
  ],
  [
    'Как получить скин?',
    'Предметы передаются через обмен Steam. Сохраните ссылку trade-URL в кабинете. После покупки вам придёт трейд-оффер, примите его в Steam.',
  ],
  [
    'Чем пополнение Steam отличается от Chips?',
    'Steam пополняется рублями на указанный аккаунт, к сумме добавляется комиссия 5%. Chips нужны только для покупки скинов в магазине. Оплата в обоих случаях картой или СБП.',
  ],
  [
    'Как оплатить покупку?',
    'Скины оплачиваются только с баланса Chips. Если Chips не хватает, в корзине появится кнопка пополнения: баланс пополняется банковской картой или СБП.',
  ],
  [
    'Нужна ли регистрация?',
    'Отдельной регистрации нет: вход выполняется через Steam. Без входа можно смотреть каталог, но нельзя делать покупки.',
  ],
  [
    'Безопасно ли указывать Steam ID?',
    'Steam ID публичный идентификатор профиля, он нужен только для зачисления средств. Пароль и коды Steam Guard мы никогда не запрашиваем.',
  ],
  [
    'Скин не пришёл, что делать?',
    'Проверьте, что trade-URL сохранён в кабинете и трейд-оффер не потерялся в Steam. Если оффера нет, напишите в поддержку с номером заказа: support@chipsloot.com.',
  ],
];
for (const [i, [heading, answer]] of faqs.entries()) {
  const article = '#faq .faq-articles > article:nth-child(' + (i + 1) + ')';
  for (const [tag, value] of [
    ['h3', heading],
    ['p', answer],
  ]) {
    rules.push({
      id: 'faq-' + (i + 1) + '-' + tag,
      selector: article + ' > ' + tag,
      toText: value,
      added: value,
    });
  }
  if (i >= 5) {
    const number = String(i + 1).padStart(2, '0');
    rules.push({ id: 'faq-' + number, selector: article, added: number + heading + answer });
    rules.push({ id: 'faq-index-' + number, selector: article + ' > .micro-label', added: number });
  }
}

rules.push({
  id: 'faq-support-email',
  selector: '#faq .faq-articles > article:nth-child(7) > p > a[href="mailto:support@chipsloot.com"]',
  added: 'support@chipsloot.com',
});

export function cartExpectations(scene, totalMinor) {
  const funds = BigInt(scene.funds ?? 0);
  const missing = scene.auth && scene.cart ? BigInt(totalMinor) - funds : 0n;
  const format = (minor) => (Number(minor) / 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 });
  return {
    topupHref:
      missing > 0n
        ? '/account?tab=balance&returnTo=cart&amount=' +
          (Number(missing < 1700n ? 1700n : missing) / 100).toFixed(2).replace(/\.00$/, '')
        : '',
    balance: scene.auth && scene.cart ? 'Ваш баланс: ' + format(funds) + ' Chips' : '',
    shortfall:
      missing > 0n
        ? 'Не хватает ' + format(missing) + ' Chips (≈ ' + format((missing * 10n + 8n) / 17n) + ' ₽)'
        : '',
  };
}
export function rulesFor(scene, totalMinor) {
  const { balance, shortfall } = cartExpectations(scene, totalMinor);
  const scoped = rules.filter((r) => {
    if (r.id === 'cart-funds' || r.id === 'cart-funds-link') return Boolean(shortfall);
    if (r.id === 'cart-guest') return scene.cart && !scene.auth;
    return true;
  });
  if (scene.cart)
    scoped.push({
      id: 'cart-method-container',
      selector: '.cart-page .order-summary > div.checkout-method',
      added: 'Оплата с баланса Chips' + balance,
    });
  if (balance)
    scoped.push({ id: 'cart-balance', selector: '.cart-page .checkout-method > p.fine-print', added: balance });
  if (shortfall)
    scoped.push({
      id: 'cart-shortfall',
      selector: '.cart-page .order-total > .total-rounding',
      text: ['Рублёвый итог рассчитан по общей сумме Chips.', shortfall],
    });
  return scoped;
}
