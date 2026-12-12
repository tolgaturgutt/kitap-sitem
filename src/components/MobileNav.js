'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import NavIcon from '@/components/NavIcon';
import { MAIN_NAV, CREATE_ITEMS, CREATE_TONES, isNavActive } from '@/lib/navigation';
import { pushBackHandler } from '@/lib/backHandler';

export default function MobileNav() {
  const pathname = usePathname();
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const viewportBaselineRef = useRef(0);

  /* ---------------- KLAVYE TESPİTİ ---------------- */
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;

    let orientationTimer;

    const updateViewport = () => {
      const viewportHeight = viewport.height;

      if (
        viewportBaselineRef.current === 0 ||
        viewportHeight > viewportBaselineRef.current
      ) {
        viewportBaselineRef.current = viewportHeight;
      }

      const keyboardHeight = viewportBaselineRef.current - viewportHeight;
      const keyboardOpen = keyboardHeight > 150;

      setIsKeyboardOpen(keyboardOpen);
      document.documentElement.classList.toggle('keyboard-open', keyboardOpen);
      document.documentElement.style.setProperty(
        '--visual-viewport-height',
        `${viewportHeight}px`
      );

      if (keyboardOpen) setShowPlusMenu(false);
    };

    const resetViewportBaseline = () => {
      viewportBaselineRef.current = 0;
      window.clearTimeout(orientationTimer);
      orientationTimer = window.setTimeout(updateViewport, 300);
    };

    updateViewport();
    viewport.addEventListener('resize', updateViewport);
    viewport.addEventListener('scroll', updateViewport);
    window.addEventListener('orientationchange', resetViewportBaseline);

    return () => {
      window.clearTimeout(orientationTimer);
      viewport.removeEventListener('resize', updateViewport);
      viewport.removeEventListener('scroll', updateViewport);
      window.removeEventListener('orientationchange', resetViewportBaseline);
      document.documentElement.classList.remove('keyboard-open');
      document.documentElement.style.removeProperty('--visual-viewport-height');
    };
  }, []);

  // Android geri tuşu açık paneli kapatsın.
  useEffect(() => {
    if (!showPlusMenu) return;
    return pushBackHandler(() => setShowPlusMenu(false));
  }, [showPlusMenu]);

  const closeMenu = () => setShowPlusMenu(false);

  const [left, right] = [MAIN_NAV.slice(0, 2), MAIN_NAV.slice(2)];

  const renderTab = (item) => {
    const active = isNavActive(pathname, item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={closeMenu}
        aria-current={active ? 'page' : undefined}
        className={`kl-press group relative flex h-14 flex-1 flex-col items-center justify-center gap-1 transition-colors ${
          active ? 'text-red-600' : 'text-gray-500 dark:text-gray-400'
        }`}
      >
        <span
          className={`flex h-8 w-14 items-center justify-center rounded-full transition-all duration-300 ease-smooth ${
            active ? 'bg-red-600/10 dark:bg-red-500/15' : 'bg-transparent'
          }`}
        >
          <NavIcon name={item.icon} className="h-[22px] w-[22px]" strokeWidth={active ? 2.1 : 1.8} />
        </span>
        <span className={`whitespace-nowrap text-[11px] leading-none ${active ? 'font-semibold' : 'font-medium'}`}>
          {item.shortLabel}
        </span>
      </Link>
    );
  };

  return (
    <>
      {/* OLUŞTUR PANELİ */}
      {showPlusMenu && !isKeyboardOpen && (
        <div data-kl className="fixed inset-0 z-[90] lg:hidden" onClick={closeMenu}>
          <div className="animate-fade-in absolute inset-0 bg-black/40 backdrop-blur-[2px]" />
          <div
            role="dialog"
            aria-label="Oluştur"
            className="animate-sheet-up absolute inset-x-3 rounded-3xl border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] p-2 shadow-2xl"
            style={{ bottom: 'calc(80px + env(safe-area-inset-bottom))', WebkitTextSizeAdjust: '100%' }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-400">Ne oluşturmak istersin?</p>
            {CREATE_ITEMS.map((item, index) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={closeMenu}
                className="animate-sheet-up flex items-center gap-3 rounded-2xl p-2.5 transition-colors active:bg-gray-100 dark:active:bg-white/5"
                style={{ animationDelay: `${40 + index * 30}ms` }}
              >
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${CREATE_TONES[item.tone]}`}>
                  <NavIcon name={item.icon} className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[15px] font-semibold text-gray-900 dark:text-white">
                    {item.label}
                    {item.badge && (
                      <span className="rounded-full bg-amber-400 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-black">
                        {item.badge}
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-[13px] text-gray-500">{item.description}</span>
                </span>
                <NavIcon name="chevronRight" className="h-4 w-4 text-gray-300 dark:text-gray-600" />
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* ALT MENÜ */}
      <nav
        data-kl
        className={`${isKeyboardOpen ? 'hidden' : 'lg:hidden'} kl-glass fixed bottom-0 left-0 right-0 z-[80] border-t border-[color:var(--kl-border)]`}
        style={{ paddingBottom: 'env(safe-area-inset-bottom)', WebkitTextSizeAdjust: '100%' }}
        aria-label="Ana menü"
      >
        <div className="mx-auto flex h-16 max-w-lg items-center px-1">
          {left.map(renderTab)}

          <div className="flex flex-1 items-center justify-center">
            <button
              type="button"
              onClick={() => setShowPlusMenu((open) => !open)}
              className={`kl-press flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-lg transition-all duration-300 ease-smooth ${
                showPlusMenu
                  ? 'rotate-45 bg-gray-900 shadow-gray-900/25 dark:bg-white dark:text-gray-900'
                  : 'bg-red-600 shadow-red-600/30'
              }`}
              aria-label={showPlusMenu ? 'Oluştur menüsünü kapat' : 'Oluştur menüsünü aç'}
              aria-expanded={showPlusMenu}
            >
              <NavIcon name="plus" className="h-6 w-6" strokeWidth={2.2} />
            </button>
          </div>

          {right.map(renderTab)}
        </div>
      </nav>
    </>
  );
}
