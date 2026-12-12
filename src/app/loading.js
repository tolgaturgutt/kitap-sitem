// Sayfa geçişlerinde anında gösterilen iskelet (veri gelirken boş ekran görünmez).
export default function Loading() {
  return (
    <div data-kl className="mx-auto max-w-[1400px] px-4 pb-16 pt-4 md:px-6 lg:px-8" aria-busy="true" aria-label="Yükleniyor">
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
