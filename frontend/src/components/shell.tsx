'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useRef, useState } from 'react';
import { Icon } from './icon';
import { useShop } from './shop-provider';

const mainLinks = [
  { href: '/catalog', label: 'Каталог скинов' },
  { href: '/#steam', label: 'Steam' },
];
const footerLinks = [
  ...mainLinks,
  { href: '/account', label: 'Кабинет' },
  { href: '/#faq', label: 'Помощь' },
  { href: '/privacy', label: 'Политика конфиденциальности' },
  { href: '/terms', label: 'Пользовательское соглашение' },
];

export function Header() {
  const { cart, loggedIn, login } = useShop();
  const path = usePathname();
  const toggle = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLElement>(null);
  const enterMenuOnTab = useRef(false);
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const open = menuPath === path;
  if (menuPath !== null && !open) setMenuPath(null);

  return (
    <>
      <a className="skip-link" href="#main">К содержимому</a>
      <header className="site-header"
        onClick={event => {
          if (event.target instanceof Element && event.target.closest('a')) setMenuPath(null);
        }}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            setMenuPath(null);
            toggle.current?.focus();
          }
        }}>
        <Link href="/" className="wordmark" aria-label="Chips — главная">chips<span aria-hidden="true">/</span></Link>
        <nav ref={navigation} className={`main-nav ${open ? 'is-open' : ''}`} aria-label="Основная навигация">
          {mainLinks.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</Link>
          ))}
        </nav>
        <div className="header-actions">
          <span className="header-rate">1 ₽ = 1,7 Chips</span>
          <Link href="/catalog?saved=1" className="icon-button header-saved" aria-label="Избранное"><Icon name="heart" /></Link>
          <Link href="/cart" className="cart-link" aria-label={`Корзина, товаров: ${cart.length}`}>
            <Icon name="cart" /><span>{String(cart.length).padStart(2, '0')}</span>
          </Link>
          {loggedIn
            ? <Link href="/account" className="header-login">Кабинет <Icon name="user" size={17} /></Link>
            : <button className="header-login" onClick={() => { setMenuPath(null); login(); }}>Войти <Icon name="steam" size={17} /></button>}
          <button ref={toggle} className="icon-button mobile-toggle" aria-label={open ? 'Закрыть меню' : 'Открыть меню'}
            aria-expanded={open}
            onClick={() => {
              enterMenuOnTab.current = !open;
              setMenuPath(open ? null : path);
            }}
            onBlur={() => { enterMenuOnTab.current = false; }}
            onKeyDown={event => {
              if (open && enterMenuOnTab.current && event.key === 'Tab' && !event.shiftKey) {
                event.preventDefault();
                navigation.current?.querySelector('a')?.focus();
              }
            }}>
            <Icon name={open ? 'close' : 'menu'} />
          </button>
        </div>
      </header>
    </>
  );
}

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-intro">
        <span className="micro-label">CHIPS / СЛЕДУЮЩИЙ РАУНД</span>
        <p>Инвентарь,<br />который выбираешь ты.</p>
        <Link href="/catalog" className="footer-arrow" aria-label="В каталог">↗</Link>
      </div>
      <nav className="footer-index" aria-label="Внизу страницы">
        {footerLinks.map(({ href, label }, index) => (
          <Link href={href} key={href}><span>{String(index + 1).padStart(2, '0')}</span>{label}</Link>
        ))}
      </nav>
      <address className="footer-company" aria-label="Реквизиты компании">
        <strong>Товарищество с ограниченной ответственностью &quot;Demerant&quot;</strong>
        <span>Организационно-правовая форма: Товарищество с ограниченной ответственностью</span>
        <span>БИН: 261040033050</span>
        <span>Юрисдикция регистрации: Республика Казахстан</span>
        <span>Юридический адрес: Казахстан, город Алматы, Наурызбайский район, Микрорайон Абай, улица Алтын Орда, дом 6/7, кв. 5, почтовый индекс 050006</span>
        <a href="mailto:support@chipsloot.com">support@chipsloot.com</a>
      </address>
      <div className="footer-payments">
        <Image src={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/payments/mir.svg`} alt="Мир" width={60} height={18} />
        <span><Image src={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/payments/sbp.svg`} alt="" width={18} height={22} />СБП</span>
      </div>
      <div className="footer-bottom">
        <Link href="/" className="footer-logo">chips/</Link><span>© 2026 · 1 ₽ = 1,7 Chips</span><a href="#main">Наверх ↑</a>
      </div>
    </footer>
  );
}
