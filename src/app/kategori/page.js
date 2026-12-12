import Link from 'next/link';
import Image from 'next/image';
import { getCategories } from '@/lib/serverData';
import NavIcon from '@/components/NavIcon';

export const metadata = {
  title: 'Keşfet: Kategoriler | KitapLab',
  description: 'KitapLab’daki tüm türleri keşfet, favori türünü bul.',
};

const GRADIENTS = [
  'from-rose-600/90',
  'from-violet-600/90',
  'from-sky-600/90',
  'from-emerald-600/90',
  'from-amber-500/90',
  'from-indigo-600/90',
  'from-pink-600/90',
  'from-teal-600/90',
];

// Kategoriler sunucuda hazırlanır; sayfa tarayıcıda hiç veri beklemez.
export default async function KategoriPage() {
  const categories = (await getCategories()) || [];

  return (
    <div data-kl className="mx-auto max-w-[1400px] px-4 pb-16 md:px-6 lg:px-8">
      <div className="mb-8 pt-2">
        <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-red-500">
          <NavIcon name="category" className="h-3.5 w-3.5" strokeWidth={2} />
          Keşfet
        </p>
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white md:text-5xl">
          Ne okumak istersin?
        </h1>
        <p className="mt-2 text-[15px] text-gray-500 dark:text-gray-400">Bir tür seç, sana göre hikayeleri bul.</p>
      </div>

      {categories.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[color:var(--kl-border)] px-6 py-20 text-center">
          <NavIcon name="category" className="mx-auto mb-3 h-10 w-10 text-gray-300 dark:text-gray-700" />
          <p className="font-semibold text-gray-500">Kategoriler şu an yüklenemedi</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4 xl:grid-cols-5">
          {categories.map((category, index) => (
            <Link
              key={category.id}
              href={`/kategori/${category.slug}`}
              className="group relative aspect-[4/3] overflow-hidden rounded-2xl bg-gray-200 ring-1 ring-[color:var(--kl-border)] transition-transform duration-500 ease-smooth hover:-translate-y-1 dark:bg-white/5 md:rounded-3xl"
            >
              {category.image_url && (
                <Image
                  src={category.image_url}
                  alt=""
                  fill
                  sizes="(max-width: 768px) 50vw, (max-width: 1200px) 33vw, 20vw"
                  className="object-cover transition-transform duration-700 ease-smooth group-hover:scale-110"
                />
              )}
              <div className={`absolute inset-0 bg-gradient-to-t ${GRADIENTS[index % GRADIENTS.length]} via-black/30 to-transparent opacity-90 transition-opacity group-hover:opacity-100`} />
              <div className="absolute inset-0 flex items-end justify-between gap-2 p-4 md:p-5">
                <h2 className="font-display text-lg font-extrabold leading-tight text-white drop-shadow-lg md:text-2xl">
                  {category.name}
                </h2>
                <span className="flex h-8 w-8 shrink-0 translate-x-2 items-center justify-center rounded-full bg-white/20 text-white opacity-0 backdrop-blur-md transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-100">
                  <NavIcon name="arrowRight" className="h-4 w-4" />
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
