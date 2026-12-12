'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { fetchCategoryData } from '@/lib/categoryData';
import NavIcon from '@/components/NavIcon';
import { BookCard, formatCount } from '@/components/Shelf';

const SORTS = [
  { id: 'popular', label: 'Popüler', icon: 'trending' },
  { id: 'newest', label: 'En yeni', icon: 'sparkle' },
  { id: 'mostRead', label: 'En çok okunan', icon: 'eye' },
];

const PAGE_SIZE = 24;

export default function CategoryClient({ slug, initialData = null }) {
  const [data, setData] = useState(initialData);
  const [sortBy, setSortBy] = useState('popular');
  const [displayCount, setDisplayCount] = useState(PAGE_SIZE);

  // Sunucu verisi yoksa tarayıcıdan çek.
  useEffect(() => {
    if (initialData) return undefined;
    let cancelled = false;
    fetchCategoryData(supabase, slug)
      .then((result) => !cancelled && setData(result))
      .catch(() => !cancelled && setData({ category: null, books: [] }));
    return () => {
      cancelled = true;
    };
  }, [initialData, slug]);

  const books = data?.books;
  const sortedBooks = useMemo(() => {
    return [...(books || [])].sort((a, b) => {
      if (sortBy === 'newest') return new Date(b.created_at) - new Date(a.created_at);
      if (sortBy === 'mostRead') return b.totalViews - a.totalViews;
      const scoreA = a.totalVotes * 5 + a.totalComments * 2 + a.totalViews;
      const scoreB = b.totalVotes * 5 + b.totalComments * 2 + b.totalViews;
      return scoreB - scoreA;
    });
  }, [books, sortBy]);

  if (!data) {
    return (
      <div data-kl className="mx-auto max-w-[1400px] px-4 pb-16 md:px-6 lg:px-8" aria-busy="true">
        <div className="kl-skeleton mb-8 h-48 rounded-[2rem]" />
        <div className="grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {Array.from({ length: 12 }).map((_, index) => (
            <div key={index} className="kl-skeleton aspect-[2/3] rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const { category } = data;

  if (!category) {
    return (
      <div data-kl className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
        <NavIcon name="category" className="mb-4 h-12 w-12 text-gray-300 dark:text-gray-700" />
        <h1 className="font-display text-2xl font-bold text-gray-900 dark:text-white">Kategori bulunamadı</h1>
        <Link href="/kategori" className="kl-press mt-6 rounded-full bg-red-600 px-6 py-3 text-sm font-bold text-white shadow-glow">
          Tüm kategoriler
        </Link>
      </div>
    );
  }

  const displayedBooks = sortedBooks.slice(0, displayCount);
  const remaining = sortedBooks.length - displayCount;
  const totalViews = sortedBooks.reduce((sum, book) => sum + (book.totalViews || 0), 0);
  const backdrop = category.image_url || sortedBooks[0]?.cover_url;

  return (
    <div data-kl className="mx-auto max-w-[1400px] px-4 pb-16 md:px-6 lg:px-8">
      {/* BAŞLIK */}
      <section className="relative -mx-4 mb-8 overflow-hidden bg-[#0b0b10] md:mx-0 md:rounded-[2rem]">
        {backdrop && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={backdrop} alt="" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-60 blur-2xl saturate-150" />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#09090c] via-[#09090c]/70 to-[#09090c]/20" />
        <div className="relative px-5 py-10 text-white sm:px-10 md:py-14">
          <Link href="/kategori" className="mb-4 inline-flex items-center gap-1 text-sm text-white/60 transition-colors hover:text-white">
            <NavIcon name="chevronLeft" className="h-4 w-4" />
            Tüm kategoriler
          </Link>
          <h1 className="font-display text-4xl font-extrabold tracking-tight md:text-6xl">{category.name}</h1>
          <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-white/70">
            <span className="inline-flex items-center gap-1.5">
              <NavIcon name="books" className="h-4 w-4" />
              {sortedBooks.length} kitap
            </span>
            <span className="inline-flex items-center gap-1.5">
              <NavIcon name="eye" className="h-4 w-4" />
              {formatCount(totalViews)} okunma
            </span>
          </p>
        </div>
      </section>

      {/* SIRALAMA */}
      <div className="mb-6 flex gap-2 overflow-x-auto scrollbar-hide">
        {SORTS.map((sort) => (
          <button
            key={sort.id}
            type="button"
            onClick={() => {
              setSortBy(sort.id);
              setDisplayCount(PAGE_SIZE);
            }}
            className={`kl-press inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
              sortBy === sort.id
                ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-white/[0.06] dark:text-gray-300 dark:hover:bg-white/10'
            }`}
          >
            <NavIcon name={sort.icon} className="h-4 w-4" />
            {sort.label}
          </button>
        ))}
      </div>

      {sortedBooks.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[color:var(--kl-border)] px-6 py-20 text-center">
          <NavIcon name="books" className="mx-auto mb-3 h-10 w-10 text-gray-300 dark:text-gray-700" />
          <p className="font-semibold text-gray-500">Bu kategoride henüz kitap yok</p>
          <Link href="/kitap-ekle" className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-red-500">
            İlk kitabı sen yaz <NavIcon name="arrowRight" className="h-4 w-4" />
          </Link>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-x-3 gap-y-6 sm:grid-cols-4 md:grid-cols-5 md:gap-x-5 lg:grid-cols-6">
            {displayedBooks.map((book) => (
              <BookCard key={book.id} book={book} className="w-full" />
            ))}
          </div>

          {remaining > 0 && (
            <div className="mt-10 flex justify-center">
              <button
                type="button"
                onClick={() => setDisplayCount((count) => count + PAGE_SIZE)}
                className="kl-press inline-flex items-center gap-2 rounded-full bg-gray-100 px-6 py-3 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-200 dark:bg-white/10 dark:text-white dark:hover:bg-white/15"
              >
                Daha fazla göster
                <span className="text-gray-400">{remaining}</span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
