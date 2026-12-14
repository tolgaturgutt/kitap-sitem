'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import NextLink from 'next/link';
import dynamic from 'next/dynamic';
import Username from '@/components/Username';
import PanoCarousel from '@/components/PanoCarousel';
import QuoteCarousel from '@/components/QuoteCarousel';
import { PanoStreakCard } from '@/components/PanoStreak';
import BookCoverImage from '@/components/BookCoverImage';
import NavIcon from '@/components/NavIcon';
import {
  SectionHeader,
  ShelfArrows,
  ShelfTrack,
  BookCard,
  BookStats,
  ShelfSkeleton,
  formatCount,
} from '@/components/Shelf';
import { fetchHomePublicData } from '@/lib/homeData';

function Link(props) {
  return <NextLink {...props} />;
}

const PanoModal = dynamic(() => import('@/components/PanoModal'), {
  ssr: false,
});

function DuyuruPaneli({ isAdmin }) {
  const [duyurular, setDuyurular] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selectedDuyuru, setSelectedDuyuru] = useState(null);
  const scrollRef = useRef(null);

  useEffect(() => {
    async function getDuyurular() {
      const { data } = await supabase
        .from('announcements')
        .select('id, title, content, image_url, display_type, type, text_color, created_at, action_link, action_text, priority')
        .eq('is_active', true)
        .order('priority', { ascending: false })
        .limit(10);
      setDuyurular(data || []);
      setLoading(false);

      // Bildirimden gelindiyse (/?duyuru=ID) ilgili duyuruyu aç.
      const linkedId = new URLSearchParams(window.location.search).get('duyuru');
      if (linkedId) {
        const linked = (data || []).find((item) => String(item.id) === linkedId);
        if (linked) setSelectedDuyuru(linked);
        window.history.replaceState(null, '', window.location.pathname);
      }
    }
    getDuyurular();
  }, []);

  useEffect(() => {
    if (duyurular.length <= 1) return;
    const interval = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % duyurular.length);
    }, 6000);
    return () => clearInterval(interval);
  }, [duyurular.length]);

  const getTypeLabel = (type) => {
    const map = { 'mujdede': '🎉 MÜJDE', 'yenilik': '🚀 YENİLİK', 'uyari': '⚠️ UYARI', 'bilgi': 'ℹ️ BİLGİ' };
    return map[type] || map.bilgi;
  };

  async function handleDeleteDuyuru(duyuruId, e) {
    if (e) e.stopPropagation();
    if (!confirm("Bu duyuruyu silmek istediğine emin misin Admin?")) return;
    const { error } = await supabase.from('announcements').delete().eq('id', duyuruId);
    if (!error) {
      setDuyurular(prev => prev.filter(d => d.id !== duyuruId));
      if (selectedDuyuru?.id === duyuruId) setSelectedDuyuru(null);
    }
  }

  // Mobilde scroll yakalamak için
  const handleScroll = () => {
    if (scrollRef.current && duyurular.length > 1) {
      const scrollLeft = scrollRef.current.scrollLeft;
      const width = scrollRef.current.offsetWidth;
      const newIndex = Math.round(scrollLeft / width);
      if (newIndex !== activeIndex) {
        setActiveIndex(newIndex);
      }
    }
  };

  if (loading || duyurular.length === 0) return null;


  const TYPE_META = {
    mujdede: { label: 'Müjde', className: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300' },
    yenilik: { label: 'Yenilik', className: 'bg-sky-50 text-sky-700 dark:bg-sky-400/10 dark:text-sky-300' },
    uyari: { label: 'Uyarı', className: 'bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-300' },
    bilgi: { label: 'Bilgi', className: 'bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-200' },
  };
  const typeMeta = (type) => TYPE_META[type] || TYPE_META.bilgi;

  // Yönetici rengi seçmediyse (varsayılan siyah) temaya uygun rengi kullan.
  const titleStyle = (color) =>
    color && !['#000000', '#000', 'black'].includes(String(color).toLowerCase()) ? { color } : undefined;

  const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;

  return (
    <>
      {selectedDuyuru && (
        <div
          className="animate-fade-in fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-md"
          onClick={() => setSelectedDuyuru(null)}
        >
          <div
            className="animate-sheet-up relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setSelectedDuyuru(null)}
              className="kl-press absolute right-4 top-4 z-30 flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-md transition-colors hover:bg-black/70"
              aria-label="Kapat"
            >
              <NavIcon name="close" className="h-5 w-5" />
            </button>

            <div className="flex-1 overflow-y-auto">
              <div className="flex flex-col md:flex-row">
                {selectedDuyuru.image_url && selectedDuyuru.display_type !== 'none' && (
                  <div className="flex shrink-0 items-center justify-center bg-gray-100 p-6 dark:bg-black/30 md:w-1/2 md:p-10">
                    <img src={selectedDuyuru.image_url} className="max-h-[300px] w-auto rounded-2xl object-contain shadow-xl md:max-h-[560px]" alt="" />
                  </div>
                )}
                <div className="flex flex-1 flex-col justify-center p-7 md:p-12">
                  <span className={`mb-4 inline-flex w-fit rounded-full px-3 py-1 text-xs font-semibold ${typeMeta(selectedDuyuru.type).className}`}>
                    {typeMeta(selectedDuyuru.type).label}
                  </span>
                  <h2
                    className="mb-5 font-display text-3xl font-bold leading-tight tracking-tight text-gray-900 dark:text-white md:text-5xl"
                    style={titleStyle(selectedDuyuru.text_color)}
                  >
                    {selectedDuyuru.title}
                  </h2>
                  <p className="mb-8 whitespace-pre-wrap font-serif text-base leading-relaxed text-gray-600 dark:text-gray-300 md:text-lg">
                    {selectedDuyuru.content}
                  </p>
                  <div className="flex flex-col items-start justify-between gap-4 border-t border-[color:var(--kl-border)] pt-6 md:flex-row md:items-center">
                    <span className="text-xs text-gray-400">
                      {new Date(selectedDuyuru.created_at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}
                    </span>
                    <div className="flex w-full gap-2 md:w-auto">
                      {selectedDuyuru.action_link && selectedDuyuru.action_text && (
                        <Link
                          href={selectedDuyuru.action_link}
                          className="kl-press inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-red-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-red-600/25 transition-colors hover:bg-red-700 md:flex-none"
                        >
                          {selectedDuyuru.action_text}
                          <NavIcon name="arrowRight" className="h-4 w-4" />
                        </Link>
                      )}
                      {isAdmin && (
                        <button
                          onClick={(e) => handleDeleteDuyuru(selectedDuyuru.id, e)}
                          className="kl-press rounded-full border border-red-200 px-5 py-3 text-sm font-semibold text-red-600 transition-colors hover:bg-red-600 hover:text-white dark:border-red-500/30"
                        >
                          Sil (Admin)
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <section className="mb-12 md:mb-16">
        <SectionHeader eyebrow="Duyurular" icon="megaphone" title="KitapLab'da neler oluyor?">
          {duyurular.length > 1 && (
            <div className="hidden items-center gap-1.5 md:flex">
              <button
                type="button"
                onClick={() => setActiveIndex((prev) => (prev - 1 + duyurular.length) % duyurular.length)}
                className="kl-press flex h-9 w-9 items-center justify-center rounded-full border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] text-gray-600 transition-colors hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
                aria-label="Önceki duyuru"
              >
                <NavIcon name="chevronLeft" className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setActiveIndex((prev) => (prev + 1) % duyurular.length)}
                className="kl-press flex h-9 w-9 items-center justify-center rounded-full border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] text-gray-600 transition-colors hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
                aria-label="Sonraki duyuru"
              >
                <NavIcon name="chevronRight" className="h-4 w-4" />
              </button>
            </div>
          )}
        </SectionHeader>

        <div
          className="-mx-4 overflow-x-auto scrollbar-hide snap-x snap-mandatory md:mx-0 md:overflow-hidden"
          ref={scrollRef}
          onScroll={handleScroll}
        >
          <div
            className="flex md:transition-transform md:duration-700 md:ease-smooth"
            style={{ transform: isDesktop ? `translateX(-${activeIndex * 100}%)` : 'none' }}
          >
            {duyurular.map((duyuru, idx) => (
              <div key={duyuru.id || idx} className="w-full flex-shrink-0 snap-center px-4 md:px-0">
                <div
                  onClick={() => setSelectedDuyuru(duyuru)}
                  className="group/card relative flex w-full cursor-pointer flex-col items-start gap-5 overflow-hidden rounded-3xl border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] p-5 text-left transition-all duration-300 hover:shadow-xl md:flex-row md:items-center md:p-7"
                >
                  <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-red-500/[0.06] blur-3xl dark:bg-red-500/10" />
                  {duyuru.image_url && duyuru.display_type !== 'none' && (
                    <div className="h-32 shrink-0 overflow-hidden rounded-2xl shadow-md md:h-36">
                      <img
                        src={duyuru.image_url}
                        className="h-full w-auto object-contain transition-transform duration-700 ease-smooth group-hover/card:scale-105"
                        alt={duyuru.title}
                      />
                    </div>
                  )}
                  <div className="relative min-w-0 flex-1">
                    <span className={`mb-3 inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${typeMeta(duyuru.type).className}`}>
                      {typeMeta(duyuru.type).label}
                    </span>
                    <h3
                      className="mb-2 line-clamp-2 font-display text-2xl font-bold leading-tight tracking-tight text-gray-900 transition-colors dark:text-white md:text-3xl"
                      style={titleStyle(duyuru.text_color)}
                    >
                      {duyuru.title}
                    </h3>
                    <p className="line-clamp-2 text-[15px] leading-relaxed text-gray-500 dark:text-gray-400">{duyuru.content}</p>
                    <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-red-600">
                      Detayları gör
                      <NavIcon name="arrowRight" className="h-4 w-4 transition-transform duration-300 ease-smooth group-hover/card:translate-x-1" />
                    </span>
                  </div>
                  {isAdmin && (
                    <button
                      onClick={(e) => handleDeleteDuyuru(duyuru.id, e)}
                      className="absolute right-4 top-4 z-10 rounded-full bg-red-600 px-3 py-1 text-[11px] font-semibold text-white opacity-0 transition-opacity group-hover/card:opacity-100"
                    >
                      Sil
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {duyurular.length > 1 && (
          <div className="mt-4 flex justify-center gap-1.5 md:hidden" aria-hidden="true">
            {duyurular.map((_, idx) => (
              <span
                key={idx}
                className={`h-1.5 rounded-full transition-all duration-500 ease-smooth ${
                  idx === activeIndex ? 'w-6 bg-red-600' : 'w-1.5 bg-gray-300 dark:bg-white/20'
                }`}
              />
            ))}
          </div>
        )}

        {duyurular.length > 1 && (
          <div className="mt-4 hidden justify-center gap-1.5 md:flex">
            {duyurular.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={`${idx + 1}. duyuru`}
                className={`h-1.5 rounded-full transition-all duration-500 ease-smooth ${
                  idx === activeIndex ? 'w-6 bg-red-600' : 'w-1.5 bg-gray-300 hover:bg-gray-400 dark:bg-white/20'
                }`}
              />
            ))}
          </div>
        )}
      </section>
    </>
  );
}

// --- ZAMAN ETİKETİ ---
function timeAgo(value) {
  if (!value) return '';
  const diff = Date.now() - new Date(value).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'Şimdi';
  if (minutes < 60) return `${minutes} dk önce`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} sa önce`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} gün önce`;
  return new Date(value).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
}

// --- OKUMAYA DEVAM ET ---
function ContinueReadingCarousel({ books }) {
  const scrollRef = useRef(null);
  if (!books || books.length === 0) return null;

  return (
    <section className="mb-12 md:mb-16">
      <SectionHeader eyebrow="Kaldığın yerden" icon="books" title="Okumaya devam et">
        {books.length > 2 && <ShelfArrows scrollRef={scrollRef} />}
      </SectionHeader>
      <ShelfTrack scrollRef={scrollRef}>
        {books.map((item, idx) => (
          <Link
            key={`${item.book_id}-${item.chapter_id}-${idx}`}
            href={`/kitap/${item.book_id}/bolum/${item.chapter_id}`}
            className="group/card flex w-[85%] flex-none snap-start items-center gap-4 rounded-2xl border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] p-3 pr-5 transition-all duration-300 ease-smooth hover:-translate-y-0.5 hover:shadow-lg sm:w-[420px]"
          >
            <div className="relative aspect-[2/3] w-[72px] shrink-0 overflow-hidden rounded-lg bg-gray-200 shadow-cover dark:bg-white/5">
              <BookCoverImage
                src={item.books?.cover_url}
                alt={item.books?.title || 'Kitap'}
                fill
                sizes="80px"
                className="object-cover transition-transform duration-700 ease-smooth group-hover/card:scale-105"
              />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="line-clamp-1 font-display text-lg font-bold leading-tight text-gray-900 dark:text-white">
                {item.books?.title}
              </h3>
              <p className="mt-1 line-clamp-1 text-sm text-gray-500 dark:text-gray-400">
                <span className="text-gray-400">Kaldığın bölüm:</span> {item.chapters?.title}
              </p>
              <BookStats
                className="mt-2"
                views={item.books?.totalViews}
                votes={item.books?.totalVotes}
                comments={item.books?.totalComments}
              />
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-600 text-white shadow-md shadow-red-600/25 transition-transform duration-300 ease-smooth group-hover/card:scale-110">
              <NavIcon name="arrowRight" className="h-4 w-4" strokeWidth={2.2} />
            </span>
          </Link>
        ))}
      </ShelfTrack>
    </section>
  );
}

// --- GENEL KİTAP RAFI ---
function BookShelf({ eyebrow, icon, title, href, linkLabel, books, ranked = false, badge, tone }) {
  const scrollRef = useRef(null);
  if (!books || books.length === 0) return null;

  return (
    <section className="mb-12 md:mb-16">
      <SectionHeader eyebrow={eyebrow} icon={icon} title={title} href={href} linkLabel={linkLabel} tone={tone}>
        <ShelfArrows scrollRef={scrollRef} />
      </SectionHeader>
      <ShelfTrack scrollRef={scrollRef}>
        {books.map((kitap, index) => (
          <BookCard
            key={kitap.id}
            book={kitap}
            rank={ranked ? index + 1 : undefined}
            badge={typeof badge === 'function' ? badge(kitap, index) : badge}
          />
        ))}
      </ShelfTrack>
    </section>
  );
}

function CategoryRow({ title, books, isFeatured = false }) {
  if (isFeatured) {
    return (
      <BookShelf
        eyebrow="Şu an popüler"
        icon="sparkle"
        title="Öne çıkanlar"
        books={books}
        badge={(_, index) => (index < 3 ? 'Trend' : undefined)}
      />
    );
  }

  return (
    <BookShelf
      eyebrow="Kategori"
      title={title}
      href={`/kategori/${title.toLowerCase().replace(/\s+/g, '-')}`}
      books={books}
    />
  );
}

// --- EDİTÖRÜN SEÇİMİ ---
function EditorsChoiceSection({ books }) {
  const scrollRef = useRef(null);
  if (!books || books.length === 0) return null;

  return (
    <section className="relative mb-12 overflow-hidden rounded-[2rem] border border-amber-200/60 bg-gradient-to-br from-amber-50 via-[color:var(--kl-surface)] to-[color:var(--kl-surface)] p-4 pt-6 dark:border-amber-400/10 dark:from-amber-400/[0.07] md:mb-16 md:p-8">
      <SectionHeader eyebrow="KitapLab seçkisi" icon="star" title="Editörün seçimi" tone="gold">
        <ShelfArrows scrollRef={scrollRef} />
      </SectionHeader>
      <ShelfTrack scrollRef={scrollRef}>
        {books.map(kitap => (
          <BookCard key={kitap.id} book={kitap} highlight />
        ))}
      </ShelfTrack>
    </section>
  );
}

// --- SON EKLENEN BÖLÜMLER ---
function RecentlyAddedChapters({ chapters, currentUser }) {
  const [selectedChapter, setSelectedChapter] = useState(null);
  const scrollRef = useRef(null);

  if (!chapters || chapters.length === 0) return null;

  const getProfileLink = (chapterBook) => {
    if (currentUser && currentUser.email === chapterBook.user_email) {
      return '/profil';
    }
    return `/yazar/${chapterBook.username}`;
  };

  return (
    <>
      {selectedChapter && (
        <div
          className="animate-fade-in fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          onClick={() => setSelectedChapter(null)}
        >
          <div
            className="animate-sheet-up relative flex w-full flex-col gap-5 rounded-3xl border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] p-6 shadow-2xl sm:w-[340px]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setSelectedChapter(null)}
              className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10 dark:hover:text-white"
              aria-label="Kapat"
            >
              <NavIcon name="close" className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-4 pr-6">
              <div className="relative aspect-[2/3] w-14 shrink-0 overflow-hidden rounded-lg bg-gray-200 shadow-cover dark:bg-white/5">
                <BookCoverImage src={selectedChapter.books?.cover_url} alt="" fill sizes="56px" className="object-cover" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-gray-400">{timeAgo(selectedChapter.published_at || selectedChapter.created_at)}</p>
                <h3 className="line-clamp-2 font-display text-lg font-bold leading-tight text-gray-900 dark:text-white">
                  {selectedChapter.title}
                </h3>
                <p className="truncate text-sm text-gray-500">{selectedChapter.books?.title}</p>
              </div>
            </div>

            <div className="flex w-full flex-col gap-2">
              <Link
                href={`/kitap/${selectedChapter.book_id}/bolum/${selectedChapter.id}`}
                className="kl-press flex w-full items-center justify-center gap-2 rounded-full bg-red-600 py-3 text-sm font-semibold text-white shadow-lg shadow-red-600/20 transition-colors hover:bg-red-700"
              >
                Bölümü oku
                <NavIcon name="arrowRight" className="h-4 w-4" />
              </Link>
              <Link
                href={getProfileLink(selectedChapter.books)}
                className="kl-press flex w-full items-center justify-center gap-2 rounded-full bg-gray-100 py-3 text-sm font-semibold text-gray-900 transition-colors hover:bg-gray-200 dark:bg-white/10 dark:text-white dark:hover:bg-white/15"
              >
                <NavIcon name="user" className="h-4 w-4" />
                Yazarın profili
              </Link>
            </div>
          </div>
        </div>
      )}

      <section className="mb-12 md:mb-16">
        <SectionHeader eyebrow="Taze çıktı" icon="sparkle" title="Son eklenen bölümler">
          <ShelfArrows scrollRef={scrollRef} />
        </SectionHeader>
        <ShelfTrack scrollRef={scrollRef}>
          {chapters.map(chapter => (
            <BookCard
              key={chapter.id}
              book={{ ...(chapter.books || {}), id: chapter.book_id, is_admin: chapter.is_admin }}
              onClick={() => setSelectedChapter(chapter)}
              showStats={false}
              badge={timeAgo(chapter.published_at || chapter.created_at)}
              className="w-[36%] sm:w-[26%] md:w-36 lg:w-40"
              coverOverlay={
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent p-2.5 pt-10">
                  <p className="line-clamp-2 text-[12px] font-semibold leading-tight text-white">{chapter.title}</p>
                </div>
              }
            />
          ))}
        </ShelfTrack>
      </section>
    </>
  );
}

// --- BÜYÜK VİTRİN (Netflix tarzı) ---
function buildHeroSlides({ homeFeaturedBook, editorsChoiceBooks, topReadBooks, featuredBooks }) {
  const slides = [];
  const seen = new Set();
  const push = (book, label, icon) => {
    if (!book?.id || !book.cover_url || seen.has(book.id) || slides.length >= 6) return;
    seen.add(book.id);
    slides.push({ book, label, icon });
  };
  push(homeFeaturedBook, 'Günün kitabı', 'sparkle');
  (editorsChoiceBooks || []).slice(0, 2).forEach((book) => push(book, 'Editörün seçimi', 'crown'));
  (topReadBooks || []).slice(0, 2).forEach((book, index) => push(book, `En çok okunan #${index + 1}`, 'trending'));
  (featuredBooks || []).forEach((book) => push(book, 'Şu an trend', 'trending'));
  return slides;
}

const HERO_INTERVAL = 7000;

function HeroSlider({ slides }) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStartX = useRef(null);
  const count = slides.length;

  useEffect(() => {
    if (count <= 1 || paused) return undefined;
    const timer = window.setTimeout(() => setActive((index) => (index + 1) % count), HERO_INTERVAL);
    return () => window.clearTimeout(timer);
  }, [active, paused, count]);

  if (!count) return null;

  const go = (direction) => setActive((index) => (index + direction + count) % count);

  return (
    <section
      className="relative -mx-4 mb-10 overflow-hidden md:-mx-6 md:mb-14 md:rounded-[2rem] lg:mx-0"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={(event) => {
        touchStartX.current = event.touches[0].clientX;
      }}
      onTouchEnd={(event) => {
        if (touchStartX.current === null) return;
        const delta = event.changedTouches[0].clientX - touchStartX.current;
        if (Math.abs(delta) > 50) go(delta < 0 ? 1 : -1);
        touchStartX.current = null;
      }}
      aria-roledescription="carousel"
      aria-label="Öne çıkan kitaplar"
    >
      <div className="relative h-[540px] sm:h-[480px] md:h-[500px] lg:h-[540px]">
        {slides.map((slide, index) => {
          const { book } = slide;
          const isActive = index === active;
          return (
            <div
              key={book.id}
              className={`absolute inset-0 transition-opacity duration-700 ease-smooth ${isActive ? 'z-10 opacity-100' : 'pointer-events-none z-0 opacity-0'}`}
              aria-hidden={!isActive}
            >
              {/* arka plan */}
              <div className="absolute inset-0 overflow-hidden bg-[#0b0b10]">
                <div className={`absolute inset-0 scale-125 blur-2xl saturate-150 transition-transform duration-[8000ms] ease-linear ${isActive ? 'translate-x-[-2%]' : ''}`}>
                  <BookCoverImage src={book.cover_url} alt="" fill sizes="100vw" className="object-cover opacity-80" />
                </div>
                <div className="absolute inset-0 bg-gradient-to-t from-[#09090c] via-[#09090c]/60 to-[#09090c]/10" />
                <div className="absolute inset-0 bg-gradient-to-r from-[#09090c]/90 via-[#09090c]/40 to-transparent" />
              </div>

              <div className="relative flex h-full flex-col justify-end gap-6 px-5 pb-16 pt-10 sm:flex-row sm:items-end sm:justify-between sm:px-10 sm:pb-16 md:px-20 lg:items-center lg:pb-14">
                {/* kapak (mobilde üstte, masaüstünde sağda) */}
                <Link
                  href={`/kitap/${book.id}`}
                  tabIndex={isActive ? 0 : -1}
                  className={`order-first mx-auto block w-36 shrink-0 transition-all duration-700 ease-smooth sm:order-last sm:mx-0 sm:w-44 md:w-52 lg:w-60 ${isActive ? 'translate-y-0 rotate-0 opacity-100' : 'translate-y-6 rotate-3 opacity-0'}`}
                >
                  <div className="relative aspect-[2/3] overflow-hidden rounded-2xl shadow-[0_40px_80px_-20px_rgba(0,0,0,0.9)] ring-1 ring-white/15">
                    <BookCoverImage src={book.cover_url} alt={book.title} fill sizes="(max-width: 640px) 150px, 240px" className="object-cover" />
                    <div className="pointer-events-none absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-black/30 via-white/10 to-transparent" />
                  </div>
                </Link>

                <div className={`max-w-xl text-center text-white transition-all delay-100 duration-700 ease-smooth sm:text-left ${isActive ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'}`}>
                  <div className="mb-3 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-red-600 to-red-500 px-3 py-1 text-[11px] font-bold uppercase tracking-wider shadow-glow">
                      <NavIcon name={slide.icon} className="h-3.5 w-3.5" strokeWidth={2.2} />
                      {slide.label}
                    </span>
                    {book.category && (
                      <span className="rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold backdrop-blur-md">{book.category}</span>
                    )}
                    {book.is_completed && (
                      <span className="rounded-full bg-emerald-500/80 px-3 py-1 text-[11px] font-semibold">Tamamlandı</span>
                    )}
                  </div>

                  <h2 className="line-clamp-2 font-display text-[32px] font-extrabold leading-[1.02] tracking-tight drop-shadow-xl sm:text-5xl lg:text-6xl">
                    {book.title}
                  </h2>

                  <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-white/75 sm:justify-start">
                    <Username username={book.username} isAdmin={book.is_admin} isPremium={book.role === 'premium'} />
                    {book.totalViews > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <NavIcon name="eye" className="h-4 w-4" /> {formatCount(book.totalViews)}
                      </span>
                    )}
                    {book.totalVotes > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <NavIcon name="heart" className="h-4 w-4" /> {formatCount(book.totalVotes)}
                      </span>
                    )}
                  </div>

                  {book.summary && (
                    <p className="mt-3 line-clamp-2 hidden text-[15px] leading-relaxed text-white/70 sm:block">{book.summary}</p>
                  )}

                  <div className="mt-6 flex items-center justify-center gap-3 sm:justify-start">
                    <Link
                      href={`/kitap/${book.id}`}
                      tabIndex={isActive ? 0 : -1}
                      className="kl-press inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-bold text-gray-900 shadow-xl transition-transform hover:scale-[1.03]"
                    >
                      <NavIcon name="play" className="h-4 w-4" />
                      Hemen oku
                    </Link>
                    <Link
                      href={`/kitap/${book.id}`}
                      tabIndex={isActive ? 0 : -1}
                      className="kl-press inline-flex items-center gap-2 rounded-full bg-white/15 px-6 py-3.5 text-sm font-bold text-white ring-1 ring-white/20 backdrop-blur-md transition-colors hover:bg-white/25"
                    >
                      <NavIcon name="info" className="h-4 w-4" />
                      Detaylar
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          );
        })}

        {/* oklar */}
        {count > 1 && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              className="kl-press absolute left-4 top-1/2 z-20 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/30 text-white ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-black/50 md:flex"
              aria-label="Önceki"
            >
              <NavIcon name="chevronLeft" className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              className="kl-press absolute right-4 top-1/2 z-20 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/30 text-white ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-black/50 md:flex"
              aria-label="Sonraki"
            >
              <NavIcon name="chevronRight" className="h-5 w-5" />
            </button>
          </>
        )}

        {/* hikaye tarzı ilerleme çubukları */}
        {count > 1 && (
          <div className="absolute inset-x-5 bottom-6 z-20 flex gap-1.5 sm:inset-x-10 sm:right-auto sm:w-72 md:left-20">
            {slides.map((slide, index) => (
              <button
                key={slide.book.id}
                type="button"
                onClick={() => setActive(index)}
                className="group relative h-6 flex-1"
                aria-label={`${index + 1}. kitap: ${slide.book.title}`}
              >
                <span className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-white/25">
                  <span
                    key={index === active ? `run-${active}-${paused}` : 'idle'}
                    className="block h-full rounded-full bg-white"
                    style={
                      index < active
                        ? { width: '100%' }
                        : index === active
                          ? paused
                            ? { width: '100%', opacity: 0.85 }
                            : { width: '0%', animation: `kl-hero-progress ${HERO_INTERVAL}ms linear forwards` }
                          : { width: '0%' }
                    }
                  />
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

// --- TOP 10 (büyük numaralı) ---
function TopTenRow({ books }) {
  const scrollRef = useRef(null);
  if (!books || books.length === 0) return null;

  return (
    <section className="mb-12 md:mb-16">
      <SectionHeader eyebrow="Okurların favorileri" icon="trending" title="Top 10" href="/en-cok-okunanlar" linkLabel="Top 100">
        <ShelfArrows scrollRef={scrollRef} />
      </SectionHeader>
      <ShelfTrack scrollRef={scrollRef} className="gap-1 md:gap-2">
        {books.slice(0, 10).map((book, index) => (
          <Link key={book.id} href={`/kitap/${book.id}`} className="group/card flex flex-none snap-start items-end">
            <span
              className="-mr-4 select-none font-display text-[110px] font-extrabold leading-[0.78] tracking-tighter text-transparent transition-colors duration-300 group-hover/card:text-red-600/20 md:-mr-5 md:text-[150px]"
              style={{ WebkitTextStroke: '2px rgba(147,147,163,0.55)' }}
              aria-hidden="true"
            >
              {index + 1}
            </span>
            <div className="relative z-10 w-28 md:w-36">
              <div className="relative aspect-[2/3] overflow-hidden rounded-xl bg-gray-200 shadow-cover transition-all duration-500 ease-smooth group-hover/card:-translate-y-1.5 group-hover/card:shadow-cover-lg dark:bg-white/5">
                <BookCoverImage src={book.cover_url} alt={book.title} fill sizes="150px" className="object-cover transition-transform duration-700 ease-smooth group-hover/card:scale-105" />
              </div>
            </div>
          </Link>
        ))}
      </ShelfTrack>
    </section>
  );
}

// --- TÜR KUTUCUKLARI ---
const TILE_GRADIENTS = [
  'from-rose-600 to-orange-500',
  'from-violet-600 to-fuchsia-500',
  'from-sky-600 to-cyan-400',
  'from-emerald-600 to-lime-400',
  'from-amber-500 to-red-500',
  'from-indigo-600 to-sky-500',
  'from-pink-600 to-rose-400',
  'from-teal-600 to-emerald-400',
];

function CategoryTiles({ categories }) {
  const scrollRef = useRef(null);
  if (!categories || categories.length === 0) return null;

  return (
    <section className="mb-12 md:mb-16">
      <SectionHeader eyebrow="Keşfet" icon="category" title="Türlere göz at" href="/kategori">
        <ShelfArrows scrollRef={scrollRef} />
      </SectionHeader>
      <ShelfTrack scrollRef={scrollRef}>
        {categories.map((category, index) => (
          <Link
            key={category.id || category.slug}
            href={`/kategori/${category.slug}`}
            className={`group/tile relative flex h-24 w-40 flex-none snap-start items-end overflow-hidden rounded-2xl bg-gradient-to-br p-3.5 md:h-28 md:w-48 ${TILE_GRADIENTS[index % TILE_GRADIENTS.length]}`}
          >
            {category.image_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={category.image_url}
                alt=""
                loading="lazy"
                className="absolute -bottom-3 -right-4 h-24 w-20 rotate-[18deg] rounded-lg object-cover shadow-xl transition-transform duration-500 ease-smooth group-hover/tile:rotate-[10deg] group-hover/tile:scale-110 md:h-28 md:w-24"
              />
            )}
            <span className="relative font-display text-lg font-extrabold leading-tight text-white drop-shadow">{category.name}</span>
          </Link>
        ))}
      </ShelfTrack>
    </section>
  );
}

// --- ANA SAYFA ---
export default function HomeClient({ initialData = null }) {
  const [publicData, setPublicData] = useState(initialData);
  const [user, setUser] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [continueReading, setContinueReading] = useState([]);
  const [selectedPano, setSelectedPano] = useState(null);

  const adminEmails = useMemo(() => publicData?.adminEmails || [], [publicData]);

  // Sunucu verisi gelmediyse (ör. geçici hata) tarayıcıdan çek.
  useEffect(() => {
    if (initialData) return undefined;
    let cancelled = false;
    fetchHomePublicData(supabase)
      .then((data) => {
        if (!cancelled) setPublicData(data);
      })
      .catch((error) => {
        console.error('Ana sayfa verileri yüklenemedi:', error);
        if (!cancelled) setPublicData((current) => current || EMPTY_HOME);
      });
    return () => {
      cancelled = true;
    };
  }, [initialData]);

  // Kullanıcıya özel kısımlar: oturum, yönetici mi, okumaya devam et.
  useEffect(() => {
    let cancelled = false;

    async function loadUserData() {
      const { data: sessionData } = await supabase.auth.getSession();
      const activeUser = sessionData?.session?.user || null;
      if (cancelled) return;
      setUser(activeUser);
      if (!activeUser) return;

      const { data: history, error } = await supabase
        .from('reading_history')
        .select(`
          id,
          book_id,
          chapter_id,
          updated_at,
          books!reading_history_book_id_fkey1 (
            id,
            title,
            cover_url,
            total_comment_count,
            total_votes,
            profiles:user_id(username, avatar_url, email, role),
            chapters (
              id,
              title,
              views
            )
          )
        `)
        .eq('user_email', activeUser.email)
        .order('updated_at', { ascending: false })
        .limit(5);

      if (cancelled || error) return;

      const items = (history || [])
        .map((item) => {
          const chapterData = item.books?.chapters?.find((chapter) => chapter.id === item.chapter_id);
          if (!chapterData || !item.books) return null;
          const book = item.books;
          return {
            ...item,
            chapters: { id: chapterData.id, title: chapterData.title },
            books: {
              ...book,
              username: book.profiles?.username || book.username,
              role: book.profiles?.role,
              totalViews: book.chapters?.reduce((sum, chapter) => sum + (chapter.views || 0), 0) || 0,
              totalVotes: book.total_votes || 0,
              totalComments: book.total_comment_count || 0,
            },
          };
        })
        .filter(Boolean);
      setContinueReading(items);
    }

    loadUserData().catch((error) => console.error('Kullanıcı verileri yüklenemedi:', error));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setIsAdmin(Boolean(user && adminEmails.includes(user.email)));
  }, [user, adminEmails]);

  const slides = useMemo(() => (publicData ? buildHeroSlides(publicData) : []), [publicData]);

  if (!publicData) {
    return (
      <div data-kl className="px-4 pb-8 md:px-6 lg:px-8" aria-busy="true" aria-label="Ana sayfa yükleniyor">
        <div className="mx-auto max-w-[1400px]">
          <div className="kl-skeleton -mx-4 mb-10 h-[540px] md:mx-0 md:h-[500px] md:rounded-[2rem]" />
          <ShelfSkeleton />
          <ShelfSkeleton />
        </div>
      </div>
    );
  }

  const {
    latestChapters,
    editorsChoiceBooks,
    topReadBooks,
    featuredBooks,
    booksByCategory,
    categories,
  } = publicData;

  return (
    <div data-kl className="px-4 pb-8 md:px-6 md:pb-12 lg:px-8">
      {selectedPano && (
        <PanoModal
          selectedPano={selectedPano}
          onClose={() => setSelectedPano(null)}
          user={user}
          adminEmails={adminEmails}
          isAdmin={isAdmin}
          isOwner={Boolean(user && user.email === selectedPano.user_email)}
        />
      )}

      <div className="mx-auto max-w-[1400px]">
        <HeroSlider slides={slides} />
        <PanoCarousel onPanoClick={(pano) => setSelectedPano(pano)} adminEmails={adminEmails} />
        <PanoStreakCard user={user} />
        <ContinueReadingCarousel books={continueReading} />
        <RecentlyAddedChapters chapters={latestChapters} currentUser={user} />
        <TopTenRow books={topReadBooks} />
        <EditorsChoiceSection books={editorsChoiceBooks} />
        <DuyuruPaneli isAdmin={isAdmin} />
        <CategoryTiles categories={categories} />
        <CategoryRow title="Öne Çıkanlar" books={featuredBooks} isFeatured={true} />
        <QuoteCarousel user={user} adminEmails={adminEmails} />
        {Object.entries(booksByCategory || {}).map(([cat, books]) => (
          <CategoryRow key={cat} title={cat} books={books} />
        ))}
      </div>
    </div>
  );
}

const EMPTY_HOME = {
  adminEmails: [],
  categories: [],
  editorsChoiceBooks: [],
  topReadBooks: [],
  featuredBooks: [],
  homeFeaturedBook: null,
  latestChapters: [],
  booksByCategory: {},
};
