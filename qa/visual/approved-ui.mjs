// Executed via page.evaluate. The archive supplies all existing elements and icons.
// The candidate can report successful checks, never markup, CSS or proposed values.
export function approvedUI({ plan, expected = {}, scene }) {
  const replay = plan !== undefined;
  const checked = {};
  const mutations = replay ? new MutationObserver(() => {}) : null;
  mutations?.observe(document.body, { subtree: true, attributes: true, characterData: true, childList: true });
  function assert(ok, detail) {
    if (!ok) throw Error('Approved UI: ' + detail);
  }
  function one(scope, selector) {
    const matches = scope.querySelectorAll(selector);
    assert(matches.length === 1, selector + ' expected once, found ' + matches.length);
    return matches[0];
  }
  function textIs(el, value) {
    assert(el.textContent.trim() === value, 'expected ' + JSON.stringify(value) + ' in ' + el.localName);
  }
  function labelText(el, value) {
    const words = [...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE && n.data.trim());
    assert(words.length === 1, 'expected one text label in ' + el.localName);
    if (replay && words[0].data.trim() !== value) words[0].data = words[0].data.replace(words[0].data.trim(), value);
    assert(words[0].data.trim() === value, 'expected label ' + value);
  }
  function element(tag, cls, content) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (content !== undefined) el.textContent = content;
    return el;
  }
  function field(input, label, type, value) {
    assert(label.control === input && label.htmlFor === input.id, 'label association: ' + label.textContent);
    assert(input.type === type && input.required && !input.disabled && input.value === value,
      'expected enabled required ' + type + ' field for ' + label.textContent);
  }
  function exactLink(scope, selector, target) {
    const link = one(scope, selector);
    assert(link.getAttribute('href') === target, 'expected link to ' + target);
    return link;
  }
  const route = scene.route.split('?')[0];
  const nav = one(document, '.main-nav');
  const footer = one(document, '.footer-index');
  for (const container of [nav, footer]) {
    labelText(exactLink(container, ':scope > a[href="/catalog"]', '/catalog'), 'Каталог скинов');
  }
  for (const hash of ['blind-choice', 'arsenal']) {
    const selector = ':scope > a[href="/#' + hash + '"]';
    if (replay) one(nav, selector).remove();
    assert(!nav.querySelector(selector), 'removed navigation link #' + hash);
  }
  checked.navigation = true;

  const format = minor => (minor / 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 });
  const rub = minor => Number((BigInt(minor) * 10n + 8n) / 17n);
  const minimum = '1 ₽ = 1,7 Chips. Минимальное пополнение — 17 Chips (10 ₽).';

  function balanceForm(panel) {
    const method = one(panel, '.topup-form-body > .payment-choice');
    if (replay) {
      assert(method.localName === 'fieldset', 'archive wallet payment fieldset');
      const row = element('div', method.className);
      row.append(element('p', '', 'Банковская карта или СБП'));
      method.replaceWith(row);
    }
    const row = one(panel, '.topup-form-body > div.payment-choice.topup-options');
    textIs(one(row, ':scope > p:only-child'), 'Банковская карта или СБП');
    assert(!panel.querySelector('input[type="radio"]'), 'unexpected payment selector');
    const input = one(panel, '.topup-amount .money-input > input');
    field(input, one(panel, '.topup-amount > label'), 'text', '1 000');
    textIs(one(panel, '.topup-total > strong'), '588,24 ₽');
    const button = one(panel, '.topup-form-action > button[type="submit"]');
    labelText(button, 'Пополнить баланс');
    assert(!button.disabled, 'wallet top-up is disabled');
  }

  if (route === '/') {
    const blind = one(document, '.home > #blind-choice');
    const categories = one(document, '.home > #categories');
    if (replay) categories.after(blind);
    assert(categories.nextElementSibling === blind, 'blind choice must follow categories');
    const converter = one(document, '.converter-heading');
    if (replay) one(converter, ':scope > p').remove();
    assert(!converter.querySelector(':scope > p'), 'unexpected converter subtitle');

    const steam = one(document, '#steam');
    const description = one(steam, ':scope > p.muted');
    if (replay) description.textContent = 'Зачисление на аккаунт Steam.';
    textIs(description, 'Зачисление на аккаунт Steam.');
    assert(!description.children.length, 'unexpected Steam description markup');
    const recipient = one(steam, '.steam-fields > div:nth-child(2)');
    const label = one(recipient, ':scope > label.field-label');
    const login = one(recipient, ':scope > input.text-input');
    const options = one(steam, '.topup-form-body > .topup-options');
    if (replay) {
      label.textContent = 'Логин Steam';
      login.removeAttribute('inputmode');
      login.maxLength = 64;
      login.placeholder = 'steam_login';
      login.autocomplete = 'off';
      const email = element('input', 'text-input');
      email.id = login.id + '-receipt';
      email.type = 'email';
      email.autocomplete = 'email';
      email.maxLength = 254;
      email.required = true;
      const receipt = element('label', 'field-label', 'Почта для чека');
      receipt.htmlFor = email.id;
      options.prepend(receipt, email);
    }
    textIs(label, 'Логин Steam');
    field(login, label, 'text', '');
    assert(login.inputMode !== 'numeric' && login.maxLength === 64 && login.placeholder === 'steam_login',
      'expected a Steam login, not the numeric Steam ID');
    const receipt = one(options, ':scope > label.field-label:first-child');
    const email = one(options, ':scope > input.text-input[type="email"]:nth-child(2)');
    textIs(receipt, 'Почта для чека');
    field(email, receipt, 'email', '');
    assert(email.autocomplete === 'email' && email.maxLength === 254, 'receipt email attributes');
    const amount = one(steam, '.steam-fields .money-input > input');
    field(amount, one(steam, '.steam-fields > div:first-child > label'), 'text', '1 000');
    const steamTotal = one(steam, '.topup-total > strong');
    textIs(steamTotal, '1\u00a0050 ₽');
    const submit = one(steam, '.topup-form-action > button[type="submit"]');
    labelText(submit, 'Пополнить Steam');
    assert(!submit.disabled, 'Steam top-up is disabled');
    balanceForm(one(document, '#balance'));

    // Only the two guaranteed offer values in the initial comparison fixture.
    assert(expected.comparisonFloats?.length === 2, 'missing comparison float fixture');
    const floats = document.querySelectorAll('#compare .compare-readout dl > div:first-child');
    assert(floats.length === 2, 'comparison must contain two float rows');
    floats.forEach((row, i) => {
      textIs(one(row, 'dt'), 'Float');
      const value = expected.comparisonFloats[i];
      assert(value === null || (Number.isFinite(value) && value >= 0 && value <= 1), 'invalid float fixture');
      const formatted = value === null ? '—' : value.toFixed(6);
      const output = one(row, 'dd');
      if (replay && output.textContent !== formatted) output.textContent = formatted;
      textIs(output, formatted);
    });

    // VV-179 sections 6.1–6.2. Entry 06 follows the approved Steam login flow.
    const faq = [
      ['Что такое Chips?', 'Chips — внутренняя валюта магазина, 1 ₽ = 1,7 Chips. Курс фиксированный, у каждого скина показаны обе цены. Минимальное пополнение — 10 ₽ (17 Chips).'],
      ['Как получить скин?', 'Предметы передаются через обмен Steam. Сохраните ссылку trade-URL в кабинете. После покупки вам придёт трейд-оффер, примите его в Steam.'],
      ['Чем пополнение Steam отличается от Chips?', 'Steam пополняется рублями на указанный аккаунт, к сумме добавляется комиссия 5%. Chips нужны только для покупки скинов в магазине. Оплата в обоих случаях картой или СБП.'],
      ['Как оплатить покупку?', 'Скины оплачиваются только с баланса Chips. Если Chips не хватает, в корзине появится кнопка пополнения: баланс пополняется банковской картой или СБП.'],
      ['Нужна ли регистрация?', 'Отдельной регистрации нет: вход выполняется через Steam. Без входа можно смотреть каталог, но нельзя делать покупки.'],
      ['Что указывать для пополнения Steam?', 'Введите логин аккаунта Steam. Пароль и коды Steam Guard мы никогда не запрашиваем.'],
      ['Скин не пришёл, что делать?', 'Проверьте, что trade-URL сохранён в кабинете и трейд-оффер не потерялся в Steam. Если оффера нет, напишите в поддержку с номером заказа: support@chipsloot.com.'],
    ];
    const list = one(document, '#faq .faq-articles');
    assert(list.children.length === (replay ? 5 : 7), 'FAQ article count');
    const address = 'support@chipsloot.com';
    faq.forEach(([question, answer], i) => {
      const index = String(i + 1).padStart(2, '0');
      if (replay && i >= 5) {
        const article = element('article');
        article.append(element('span', 'micro-label', index), element('h3'), element('p'));
        list.append(article);
      }
      const article = list.children[i];
      assert(article.localName === 'article' && article.children.length === 3, 'FAQ article ' + index);
      textIs(one(article, ':scope > span.micro-label:first-child'), index);
      const heading = one(article, ':scope > h3:nth-child(2)');
      const p = one(article, ':scope > p:last-child');
      if (replay) {
        heading.textContent = question;
        p.textContent = answer;
        if (i === 6) {
          const link = element('a', '', address);
          link.href = 'mailto:' + address;
          p.replaceChildren(answer.slice(0, answer.indexOf(address)), link, '.');
        }
      }
      textIs(heading, question);
      textIs(p, answer);
      if (i === 6) textIs(exactLink(p, ':scope > a:only-child', 'mailto:' + address), address);
    });
    checked.home = true;
  }

  if (route === '/account') {
    if (!scene.auth) {
      const button = one(document, '.account-guest > button.button.primary');
      labelText(button, 'Войти через Steam');
      assert(!button.disabled, 'account login is disabled');
    } else {
      const steamId = one(document, '.account-sidebar .steam-id');
      if (replay) steamId.textContent = '76561198000000001';
      textIs(steamId, '76561198000000001');
      if (scene.action === 'balance') {
        const panel = one(document, '.account-topup');
        const caption = one(panel, ':scope > p.muted');
        if (replay) caption.textContent = minimum;
        textIs(caption, minimum);
        balanceForm(panel);
      } else {
        const overview = one(document, '.account-tab-overview');
        const trade = one(overview, ':scope > .trade-panel');
        const recent = one(overview, ':scope > .recent-panel');
        const funds = scene.funds ?? 0;
        const price = one(overview, '.account-balance .price-main');
        labelText(price, format(funds));
        textIs(one(price, ':scope > small'), 'Chips');
        const fiat = one(overview, '.account-balance .price-rub');
        if (replay && funds !== 0) {
          // Price renders the prefix, amount and currency in separate text runs.
          const number = [...fiat.childNodes].find(n => n.nodeType === Node.TEXT_NODE && n.data === '0');
          assert(number, 'archive ruble amount text');
          number.data = format(rub(funds));
        }
        textIs(fiat, '≈ ' + format(rub(funds)) + ' ₽');
        exactLink(trade, '.trade-form > a.text-link', 'https://steamcommunity.com/my/tradeoffers/privacy');
        if (replay) {
          const panel = element('section', 'account-panel');
          const heading = element('div', 'panel-heading');
          heading.append(element('h2', '', 'Электронная почта'));
          const button = element('button', 'text-link', 'Подтвердить почту ');
          button.append(one(recent, '.panel-heading > button.text-link > svg').cloneNode(true));
          panel.append(heading, button);
          trade.after(panel);
        }
        const panel = one(overview, ':scope > .trade-panel + section.account-panel');
        assert(panel.nextElementSibling === recent, 'email panel order');
        textIs(one(panel, ':scope > .panel-heading > h2'), 'Электронная почта');
        const button = one(panel, ':scope > button.text-link');
        textIs(button, 'Подтвердить почту');
        assert(!button.disabled, 'email linking disabled');
      }
    }
    checked.account = true;
  }

  if (route === '/cart' && scene.cart) {
    const summary = one(document, '.cart-page .order-summary');
    const method = one(summary, ':scope > .checkout-method');
    const cta = one(summary, ':scope > .button.primary.full');
    const rounding = one(summary, '.order-total > .total-rounding');
    const trade = one(document, '.cart-page .delivery-note a.text-link');
    const tradeHref = '/account?trade=1&returnTo=cart';
    const { balance, shortfall, totalMinor, topupHref } = expected;
    assert(Number.isSafeInteger(totalMinor) && totalMinor > 0, 'missing cart total fixture');
    if (replay) {
      const row = element('div', method.className);
      row.append(element('p', '', 'Оплата с баланса Chips'));
      if (scene.auth) row.append(element('p', 'fine-print', balance));
      method.replaceWith(row);
      one(summary, ':scope > .payment-row').remove();
      trade.href = tradeHref;
      if (shortfall) {
        rounding.textContent = shortfall;
        const link = element('a', cta.className, 'Пополнить баланс ');
        link.href = topupHref;
        link.append(one(cta, ':scope > svg'));
        cta.replaceWith(link);
      }
    }
    const row = one(summary, ':scope > div.checkout-method');
    assert(row.children.length === (scene.auth ? 2 : 1), 'cart balance visibility');
    textIs(one(row, ':scope > p:first-child'), 'Оплата с баланса Chips');
    if (scene.auth) textIs(one(row, ':scope > p.fine-print:last-child'), balance);
    assert(!summary.querySelector('.payment-row,fieldset,input[type="radio"]'), 'unexpected cart payment method');
    textIs(one(summary, '.order-total > strong'), format(totalMinor) + ' Chips');
    textIs(one(summary, '.order-total > span:nth-child(3)'), '≈ ' + format(rub(totalMinor)) + ' ₽');
    textIs(rounding, shortfall || 'Рублёвый итог рассчитан по общей сумме Chips.');
    assert(trade.getAttribute('href') === tradeHref, 'cart return from trade URL setup');
    if (shortfall) {
      textIs(exactLink(summary, ':scope > a.button.primary.full', topupHref), 'Пополнить баланс');
    } else {
      const button = one(summary, ':scope > button.button.primary.full');
      labelText(button, scene.auth ? 'Купить предметы' : 'Войти через Steam');
      assert(!button.disabled, 'cart action disabled');
    }
    checked.cart = true;
  }

  if (route === '/item' || scene.action === 'modal' || (scene.transition === 'modal' && !scene.exit)) {
    const row = one(document, '.product-detail .payment-row');
    if (replay) one(row, ':scope > b:nth-child(3)').remove();
    labelText(one(row, ':scope > span:first-child'), 'Оплата');
    labelText(one(row, ':scope > b:last-child'), 'с баланса Chips');
    assert(row.children.length === 2, 'product payment method count');
    checked.productPayment = true;
  }

  if (!replay) return checked;
  const count = mutations.takeRecords().length;
  mutations.disconnect();
  return count;
}
