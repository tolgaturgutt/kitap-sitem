// Sayfa verisi gelirken logo yerine sayfanın iskeletini gösterir
// (kullanıcı neyin geleceğini görür, bekleme daha kısa hissedilir).
export default function PageSkeleton({ variant = 'grid' }) {
  if (variant === 'reader') {
    return (
      <div data-kl className="mx-auto max-w-2xl px-5 pb-16 pt-10" aria-busy="true" aria-label="Yükleniyor">
        <div className="kl-skeleton mx-auto mb-3 h-4 w-32 rounded-full" />
        <div className="kl-skeleton mx-auto mb-10 h-9 w-3/4 rounded-xl" />
        {Array.from({ length: 12 }).map((_, index) => (
          <div key={index} className="kl-skeleton mb-3 h-4 rounded" style={{ width: `${88 - ((index * 7) % 30)}%` }} />
        ))}
      </div>
    );
  }

  if (variant === 'profile') {
    return (
      <div data-kl className="mx-auto max-w-6xl px-4 pb-16 pt-4 md:px-6" aria-busy="true" aria-label="Yükleniyor">
        <div className="kl-skeleton mb-8 h-80 rounded-3xl" />
        <div className="mb-8 flex gap-2">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="kl-skeleton h-10 w-24 rounded-full" />
          ))}
        </div>
        <div className="grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-5">
          {Array.from({ length: 10 }).map((_, index) => (
            <div key={index} className="kl-skeleton aspect-[2/3] rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'list') {
    return (
      <div data-kl className="mx-auto max-w-4xl px-4 pb-16 pt-6 md:px-6" aria-busy="true" aria-label="Yükleniyor">
        <div className="kl-skeleton mb-8 h-9 w-64 rounded-xl" />
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="kl-skeleton h-24 rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div data-kl className="mx-auto max-w-[1400px] px-4 pb-16 pt-6 md:px-6 lg:px-8" aria-busy="true" aria-label="Yükleniyor">
      <div className="kl-skeleton mb-3 h-4 w-28 rounded-full" />
      <div className="kl-skeleton mb-8 h-9 w-72 max-w-full rounded-xl" />
      <div className="grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
        {Array.from({ length: 12 }).map((_, index) => (
          <div key={index}>
            <div className="kl-skeleton mb-2.5 aspect-[2/3] w-full rounded-xl" />
            <div className="kl-skeleton mb-1.5 h-3.5 w-4/5 rounded" />
            <div className="kl-skeleton h-3 w-1/2 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}
