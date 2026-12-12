'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import NavIcon from '@/components/NavIcon';
import { CREATE_ITEMS, CREATE_TONES, isNavActive } from '@/lib/navigation';

const GROUPS = [
  {
    items: [
      { href: '/', label: 'Ana Sayfa', icon: 'home' },
      { href: '/kategori', label: 'Keşfet', icon: 'category' },
      { href: '/en-cok-okunanlar', label: 'En Çok Okunanlar', icon: 'trending' },
      { href: '/alintilar', label: 'Alıntılar', icon: 'quote' },
      { href: '/panolar', label: 'Panolar', icon: 'pin' },
    ],
  },
  {
    title: 'Senin için',
    items: [
      { href: '/kitaplarim', label: 'Kitaplarım', icon: 'write' },
      { href: '/kutuphane', label: 'Kütüphanem', icon: 'library' },
    ],
  },
  {
    title: 'Topluluk',
    items: [
      { href: '/etkinlikler', label: 'Etkinlikler', icon: 'calendar' },
      { href: '/siralama', label: 'Sıralama', icon: 'ranking' },
    ],
  },
];

// Masaüstünde sabit duran sol menü (Spotify / uygulama tarzı).
export default function AppSidebar() {
  const pathname = usePathname();
  const [createOpen, setCreateOpen] = useState(false);
  const createRef = useRef(null);

  useEffect(() => {
    if (!createOpen) return undefined;
    const handle = (event) => {
      if (createRef.current && !createRef.current.contains(event.target)) setCreateOpen(false);
    };
    const onKey = (event) => event.key === 'Escape' && setCreateOpen(false);
    document.addEventListener('mousedown', handle);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', handle);
      document.removeEventListener('keydown', onKey);
    };
  }, [createOpen]);

  return (
    <aside
      data-kl
      className="fixed inset-y-0 left-0 z-[95] hidden w-[var(--kl-sidebar-w)] flex-col border-r border-[color:var(--kl-border)] bg-[color:var(--kl-bg)] lg:flex"
      aria-label="Ana menü"
    >
      {/* LOGO */}
      <Link href="/" className="group flex h-16 shrink-0 items-center gap-2.5 px-5" aria-label="KitapLab ana sayfa">
        <span className="relative block h-9 w-9">
          <Image
            src="/logo-gunduz.png"
            alt=""
            width={36}
            height={36}
            className="h-full w-full object-contain transition-transform duration-300 ease-spring group-hover:-rotate-12 group-hover:scale-110 dark:hidden"
            priority
          />
          <Image
            src="/logo-gece.png"
            alt=""
            width={36}
            height={36}
            className="hidden h-full w-full object-contain transition-transform duration-300 ease-spring group-hover:-rotate-12 group-hover:scale-110 dark:block"
            priority
          />
        </span>
        <span className="font-display text-[22px] font-extrabold tracking-tight">
          <span className="text-gray-900 dark:text-white">Kitap</span>
          <span className="bg-gradient-to-r from-red-500 to-orange-400 bg-clip-text text-transparent">Lab</span>
        </span>
      </Link>

      {/* OLUŞTUR */}
      <div className="relative px-4 pb-2 pt-1" ref={createRef}>
        <button
          type="button"
          onClick={() => setCreateOpen((open) => !open)}
          aria-expanded={createOpen}
          className="kl-press flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-red-500 text-sm font-bold text-white shadow-glow transition-[filter] hover:brightness-110"
        >
          <NavIcon
            name="plus"
            className={`h-[18px] w-[18px] transition-transform duration-300 ease-smooth ${createOpen ? 'rotate-45' : ''}`}
            strokeWidth={2.4}
          />
          Oluştur
        </button>

        {createOpen && (
          <div className="animate-pop-in absolute left-4 right-[-12rem] top-full z-[160] mt-2 overflow-hidden rounded-2xl border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] p-1.5 shadow-2xl">
            {CREATE_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setCreateOpen(false)}
                className="flex items-center gap-3 rounded-xl p-2.5 transition-colors hover:bg-gray-100 dark:hover:bg-white/5"
              >
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${CREATE_TONES[item.tone]}`}>
                  <NavIcon name={item.icon} className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white">
                    {item.label}
                    {item.badge && (
                      <span className="rounded-full bg-amber-400 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-black">
                        {item.badge}
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-xs text-gray-500">{item.description}</span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* MENÜ */}
      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {GROUPS.map((group, groupIndex) => (
          <div key={groupIndex} className="mt-4 first:mt-2">
            {group.title && (
              <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-400 dark:text-gray-500">
                {group.title}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = isNavActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium transition-colors ${
                        active
                          ? 'bg-gray-900/[0.06] text-gray-900 dark:bg-white/[0.08] dark:text-white'
                          : 'text-gray-500 hover:bg-gray-900/[0.04] hover:text-gray-900 dark:text-gray-400 dark:hover:bg-white/[0.04] dark:hover:text-white'
                      }`}
                    >
                      {active && (
                        <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-red-500" />
                      )}
                      <NavIcon
                        name={item.icon}
                        className={`h-5 w-5 shrink-0 transition-colors ${active ? 'text-red-500' : ''}`}
                        strokeWidth={active ? 2.1 : 1.8}
                      />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* PREMIUM KARTI */}
      <div className="shrink-0 p-4">
        <Link
          href="/premium"
          className="group relative block overflow-hidden rounded-2xl border border-amber-400/20 bg-gradient-to-br from-amber-400/15 via-orange-500/10 to-red-500/10 p-4 transition-colors hover:border-amber-400/40"
        >
          <div className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-amber-400/20 blur-2xl transition-transform duration-500 group-hover:scale-150" />
          <div className="relative flex items-center gap-2 text-sm font-bold text-amber-700 dark:text-amber-300">
            <NavIcon name="crown" className="h-4 w-4" />
            Plus & Premium
          </div>
          <p className="relative mt-1 text-xs leading-relaxed text-gray-600 dark:text-gray-400">
            Ayrıcalıkları ve LabCoin avantajlarını keşfet.
          </p>
        </Link>
        <p className="mt-3 px-1 text-[11px] text-gray-400 dark:text-gray-600">© {new Date().getFullYear()} KitapLab</p>
      </div>
    </aside>
  );
}
