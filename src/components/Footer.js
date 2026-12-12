'use client';

import Link from 'next/link';
import { useState, useEffect } from 'react';
import { Capacitor } from '@capacitor/core';

const LINK_GROUPS = [
  {
    title: 'Keşfet',
    links: [
      { href: '/kategori', label: 'Kategoriler' },
      { href: '/en-cok-okunanlar', label: 'En Çok Okunanlar' },
      { href: '/alintilar', label: 'Alıntılar' },
      { href: '/siralama', label: 'Liderlik Tablosu' },
    ],
  },
  {
    title: 'Yazarlar için',
    links: [
      { href: '/kitap-ekle', label: 'Kitap Yaz' },
      { href: '/kitaplarim', label: 'Kitaplarım' },
      { href: '/etkinlikler', label: 'Etkinlikler' },
      { href: '/premium', label: 'Plus & Premium' },
    ],
  },
  {
    title: 'Kurumsal',
    links: [
      { href: '/iletisim', label: 'İletişim' },
      { href: '/kurallar', label: 'Topluluk Kuralları' },
      { href: '/kvkk', label: 'KVKK Aydınlatma Metni' },
    ],
  },
];

export default function Footer() {
  const currentYear = new Date().getFullYear();
  const [openGroup, setOpenGroup] = useState(null);
  const [isApp, setIsApp] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (window.Capacitor) {
        setIsApp(Capacitor.isNativePlatform());
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  // APK / IPA → footer yok
  if (isApp) return null;

  return (
    <footer data-kl className="mt-16 w-full border-t border-[color:var(--kl-border)] pb-28 pt-14 transition-colors duration-300 lg:pb-10">
      <div className="mx-auto max-w-7xl px-6 md:px-10">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)]">
          <div className="max-w-sm">
            <Link href="/" className="inline-block font-display text-3xl font-bold tracking-tight">
              <span className="text-gray-900 dark:text-white">Kitap</span>
              <span className="text-red-600">Lab</span>
            </Link>

            <p className="mt-4 font-serif text-[15px] leading-relaxed text-gray-500 dark:text-gray-400">
              Yazarların hayal dünyasını okurlarla buluşturan yeni nesil dijital yayıncılık platformu.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-2">
              <a
                href="mailto:iletisim@kitaplab.com"
                className="kl-press rounded-full border border-[color:var(--kl-border)] px-4 py-2 text-sm text-gray-600 transition-colors hover:border-gray-300 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
              >
                iletisim@kitaplab.com
              </a>
              <a
                href="https://instagram.com/kitaplabtr"
                target="_blank"
                rel="noopener noreferrer"
                className="kl-press inline-flex items-center gap-2 rounded-full bg-gradient-to-tr from-purple-600 via-pink-600 to-orange-500 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-pink-600/20 transition-shadow hover:shadow-lg hover:shadow-pink-600/30"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <rect x="3" y="3" width="18" height="18" rx="5" />
                  <circle cx="12" cy="12" r="4" />
                  <circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" />
                </svg>
                kitaplabtr
              </a>
            </div>
          </div>

          {LINK_GROUPS.map((group) => {
            const isOpen = openGroup === group.title;
            return (
              <div key={group.title} className="border-b border-[color:var(--kl-border)] pb-4 md:border-0 md:pb-0">
                <button
                  type="button"
                  onClick={() => setOpenGroup(isOpen ? null : group.title)}
                  className="flex w-full items-center justify-between py-1 md:pointer-events-none md:cursor-default"
                  aria-expanded={isOpen}
                >
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-400">{group.title}</h3>
                  <span className={`text-lg text-gray-400 transition-transform duration-300 md:hidden ${isOpen ? 'rotate-45' : ''}`}>+</span>
                </button>
                <ul className={`mt-3 space-y-2.5 text-[15px] ${isOpen ? 'block' : 'hidden md:block'}`}>
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="text-gray-600 transition-colors hover:text-red-600 dark:text-gray-300 dark:hover:text-red-400"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-2 border-t border-[color:var(--kl-border)] pt-6 text-xs text-gray-400 md:flex-row md:items-center">
          <p>© {currentYear} KitapLab. Tüm hakları saklıdır.</p>
          <p className="font-serif italic">Kendi hikayeni yaz, oku ve paylaş.</p>
        </div>
      </div>
    </footer>
  );
}
