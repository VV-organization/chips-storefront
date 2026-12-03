'use client';

import Script from 'next/script';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';

const metrikaId = 114832372;
const gtmId = 'GTM-T8GFJDH9';

declare global {
  interface Window {
    ym?: (id: number, method: 'hit', url: string, options: { referer: string; title: string }) => void;
  }
}

const bootstrap = `
  window.dataLayer = window.dataLayer || [];
  function gtag() { dataLayer.push(arguments); }
  gtag('js', new Date());
  dataLayer.push({'gtm.start': Date.now(), event: 'gtm.js'});

  window.ym = window.ym || function () { (ym.a = ym.a || []).push(arguments); };
  ym.l = Date.now();
  var entryUrl = new URL(location.href);
  if (entryUrl.pathname === '/payments/return') entryUrl.searchParams.delete('session');
  ym(${metrikaId}, 'init', {
    ssr: true, defer: true, webvisor: true, clickmap: true, ecommerce: 'dataLayer',
    referrer: document.referrer, url: entryUrl.href, accurateTrackBounce: true, trackLinks: true
  });
`;

export function StorefrontAnalytics() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const previous = useRef<string | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (pathname === '/payments/return') url.searchParams.delete('session');
    const href = url.href;
    if (previous.current === href || !window.ym) return;
    window.ym(metrikaId, 'hit', href, {
      referer: previous.current ?? document.referrer,
      title: document.title || document.querySelector('main h1')?.textContent || pathname,
    });
    previous.current = href;
  }, [pathname, search]);

  return (
    <>
      <Script id="chips-analytics-init" strategy="beforeInteractive">{bootstrap}</Script>
      <Script src={`https://www.googletagmanager.com/gtm.js?id=${gtmId}`} />
      <Script src={`https://mc.yandex.ru/metrika/tag.js?id=${metrikaId}`} />
      <noscript>
        {/* The noscript counter needs a direct request to Metrika. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`https://mc.yandex.ru/watch/${metrikaId}`} width="1" height="1" alt=""
          style={{ position: 'absolute', left: '-9999px' }} />
      </noscript>
    </>
  );
}
