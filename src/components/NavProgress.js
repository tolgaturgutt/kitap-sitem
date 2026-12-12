'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

// Sayfa geçişlerinde en üstte ince bir ilerleme çizgisi gösterir.
// Tıklama anında başlar, yeni sayfa ekrana gelince tamamlanır; böylece
// sayfa verisi yüklenirken uygulama "donmuş" hissi vermez.
export default function NavProgress() {
  const pathname = usePathname();
  const barRef = useRef(null);
  const timersRef = useRef([]);
  const activeRef = useRef(false);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return undefined;

    const clearTimers = () => {
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
      timersRef.current = [];
    };

    const setBar = (scale, opacity) => {
      bar.style.transform = `scaleX(${scale})`;
      bar.style.opacity = String(opacity);
    };

    const finish = () => {
      if (!activeRef.current) return;
      activeRef.current = false;
      clearTimers();
      setBar(1, 1);
      timersRef.current.push(
        window.setTimeout(() => setBar(1, 0), 220),
        window.setTimeout(() => {
          bar.style.transition = 'none';
          setBar(0, 0);
        }, 600)
      );
    };

    const start = () => {
      clearTimers();
      activeRef.current = true;
      bar.style.transition = 'none';
      setBar(0, 1);
      // Yeniden çizime zorla ki geçiş sıfırdan başlasın.
      void bar.getBoundingClientRect();
      bar.style.transition = '';
      setBar(0.25, 1);
      timersRef.current.push(
        window.setTimeout(() => setBar(0.55, 1), 250),
        window.setTimeout(() => setBar(0.75, 1), 900),
        window.setTimeout(() => setBar(0.9, 1), 2500),
        window.setTimeout(finish, 6000)
      );
    };

    const handleClick = (event) => {
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return;

      // Link içindeki butonlar (ör. bildirimi sil) gezinme başlatmaz.
      const innerButton = event.target.closest('button, [role="button"]');
      if (innerButton && anchor.contains(innerButton)) return;

      let url;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname) return;

      start();
    };

    bar.__klFinish = finish;
    // "capture": next/link tıklamayı kendi içinde engellediği için olayı
    // ondan önce yakalıyoruz.
    document.addEventListener('click', handleClick, true);
    return () => {
      clearTimers();
      document.removeEventListener('click', handleClick, true);
    };
  }, []);

  useEffect(() => {
    barRef.current?.__klFinish?.();
  }, [pathname]);

  return (
    <div
      ref={barRef}
      className="kl-progress"
      style={{ width: '100%', transform: 'scaleX(0)', opacity: 0 }}
      aria-hidden="true"
    />
  );
}
