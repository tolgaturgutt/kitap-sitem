'use client';

import Link from 'next/link';
import NavIcon from '@/components/NavIcon';
import BookCoverImage from '@/components/BookCoverImage';
import Username from '@/components/Username';

// --- Sayı biçimi: 1200 -> 1.2K (sitenin geri kalanıyla aynı) ---
export function formatCount(num) {
  if (!num) return '0';
  if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
  return String(num);
}

// --- Bölüm başlığı ---
export function SectionHeader({ eyebrow, title, href, linkLabel = 'Tümünü gör', icon, children, tone = 'brand' }) {
  const toneClass = {
    brand: 'text-red-600 dark:text-red-400',
    gold: 'text-amber-600 dark:text-amber-400',
    sky: 'text-sky-600 dark:text-sky-400',
  }[tone];

  return (
    <div className="mb-4 flex items-end justify-between gap-4 md:mb-5">
      <div className="min-w-0">
        {eyebrow && (
          <p className={`mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] ${toneClass}`}>
            {icon && <NavIcon name={icon} className="h-3.5 w-3.5" strokeWidth={2} />}
            {eyebrow}
          </p>
        )}
        <h2 className="truncate font-display text-[22px] font-extrabold leading-tight tracking-tight text-gray-900 dark:text-white md:text-[26px]">
          {title}
        </h2>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {children}
        {href && (
          <Link
            href={href}
            className="group inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1 py-1 text-sm font-medium text-gray-500 transition-colors hover:text-red-600 dark:text-gray-400"
          >
            {linkLabel}
            <NavIcon name="arrowRight" className="h-4 w-4 transition-transform duration-300 ease-smooth group-hover:translate-x-0.5" />
          </Link>
        )}
      </div>
    </div>
  );
}

// --- Rafı kaydırma okları (masaüstü) ---
export function ShelfArrows({ scrollRef, step = 0.8 }) {
  const scroll = (dir) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * step, behavior: 'smooth' });
  };

  const btn =
    'kl-press flex h-9 w-9 items-center justify-center rounded-full border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] text-gray-600 transition-colors hover:border-gray-300 hover:text-gray-900 dark:text-gray-300 dark:hover:border-white/20 dark:hover:text-white';

  return (
    <div className="hidden items-center gap-1.5 md:flex">
      <button type="button" onClick={() => scroll(-1)} className={btn} aria-label="Geri kaydır">
        <NavIcon name="chevronLeft" className="h-4 w-4" />
      </button>
      <button type="button" onClick={() => scroll(1)} className={btn} aria-label="İleri kaydır">
        <NavIcon name="chevronRight" className="h-4 w-4" />
      </button>
    </div>
  );
}

// --- Yatay raf ---
export function ShelfTrack({ scrollRef, children, className = '' }) {
  return (
    <div
      ref={scrollRef}
      className={`-mx-4 flex snap-x gap-3.5 overflow-x-auto scroll-px-4 px-4 pb-3 pt-1 scrollbar-hide md:-mx-1 md:gap-5 md:scroll-px-1 md:px-1 ${className}`}
    >
      {children}
    </div>
  );
}

// --- Kitap istatistikleri ---
export function BookStats({ views, votes, comments, className = '' }) {
  return (
    <div className={`flex items-center gap-2.5 text-[11px] tabular-nums text-gray-400 ${className}`}>
      <span className="inline-flex items-center gap-1" title="Okunma">
        <NavIcon name="eye" className="h-3.5 w-3.5" />
        {formatCount(views)}
      </span>
      <span className="inline-flex items-center gap-1" title="Beğeni">
        <NavIcon name="heart" className="h-3.5 w-3.5" />
        {formatCount(votes)}
      </span>
      <span className="hidden items-center gap-1 sm:inline-flex" title="Yorum">
        <NavIcon name="comment" className="h-3.5 w-3.5" />
        {formatCount(comments)}
      </span>
    </div>
  );
}

// --- Kitap kartı ---
export function BookCard({
  book,
  href,
  rank,
  badge,
  showStats = true,
  showAuthors = true,
  highlight = false,
  coverOverlay,
  onClick,
  className = 'w-[36%] sm:w-[26%] md:w-36 lg:w-40',
}) {
  const Wrapper = onClick ? 'button' : Link;
  const wrapperProps = onClick
    ? { type: 'button', onClick, className: `group/card flex flex-none snap-start flex-col self-start text-left ${className}` }
    : { href: href || `/kitap/${book.id}`, className: `group/card flex-none snap-start ${className}` };

  return (
    <Wrapper {...wrapperProps}>
      <div
        className={`relative mb-2.5 aspect-[2/3] w-full overflow-hidden rounded-xl bg-gray-200 shadow-cover transition-all duration-500 ease-smooth group-hover/card:-translate-y-1 group-hover/card:shadow-cover-lg dark:bg-white/5 ${
          highlight ? 'ring-2 ring-amber-400/70 ring-offset-2 ring-offset-[color:var(--kl-bg)]' : ''
        }`}
      >
        <BookCoverImage
          src={book.cover_url}
          alt={book.title}
          fill
          sizes="(max-width: 768px) 40vw, 180px"
          className="object-cover transition-transform duration-700 ease-smooth group-hover/card:scale-[1.04]"
        />
        {/* kitap sırtı ışığı */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-3 bg-gradient-to-r from-black/20 via-white/10 to-transparent" />
        {typeof rank === 'number' && (
          <span className="absolute left-0 top-0 flex h-8 min-w-[2rem] items-center justify-center rounded-br-xl bg-gray-900/85 px-2 font-display text-sm font-semibold text-white backdrop-blur-sm">
            {rank}
          </span>
        )}
        {badge && (
          <span className="absolute right-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-gray-900 shadow-sm backdrop-blur-sm">
            {badge}
          </span>
        )}
        {coverOverlay}
      </div>

      <h3 className="flex items-center gap-1 text-[13px] font-semibold leading-snug text-gray-900 transition-colors group-hover/card:text-red-600 dark:text-white md:text-sm">
        {book.is_editors_choice && (
          <NavIcon name="star" className="h-3.5 w-3.5 shrink-0 text-amber-500" />
        )}
        <span className="line-clamp-1">{book.title}</span>
      </h3>

      {showAuthors && (
        <div className="mt-0.5 flex min-w-0 flex-col text-xs text-gray-500 dark:text-gray-400">
          <span className="truncate">
            <Username username={book.username} isAdmin={book.is_admin} isPremium={book.role === 'premium'} />
          </span>
          {book.co_author_name && (
            <span className="truncate">
              <Username
                username={book.co_author_name}
                isAdmin={book.co_author_is_admin}
                isPremium={book.co_author_role === 'premium'}
              />
            </span>
          )}
        </div>
      )}

      {book.is_completed && (
        <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300">
          <NavIcon name="check" className="h-3 w-3" strokeWidth={2.4} />
          Tamamlandı
        </span>
      )}

      {showStats && (
        <BookStats className="mt-1.5" views={book.totalViews} votes={book.totalVotes} comments={book.totalComments} />
      )}
    </Wrapper>
  );
}

// --- Raf iskeleti ---
export function ShelfSkeleton({ count = 6 }) {
  return (
    <div className="mb-12">
      <div className="kl-skeleton mb-2 h-3 w-24 rounded-full" />
      <div className="kl-skeleton mb-5 h-7 w-56 rounded-lg" />
      <div className="flex gap-4 overflow-hidden">
        {Array.from({ length: count }).map((_, index) => (
          <div key={index} className="w-[36%] shrink-0 sm:w-[26%] md:w-36 lg:w-40">
            <div className="kl-skeleton mb-2.5 aspect-[2/3] w-full rounded-xl" />
            <div className="kl-skeleton mb-1.5 h-3.5 w-4/5 rounded" />
            <div className="kl-skeleton h-3 w-1/2 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}
