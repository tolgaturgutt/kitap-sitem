// Ana menü ve "Oluştur" menüsü tek yerden yönetilir.
// Masaüstü üst bar, mobil alt bar ve oluştur paneli bu listeleri kullanır.

export const MAIN_NAV = [
  { href: '/kategori', label: 'Keşfet', shortLabel: 'Keşfet', icon: 'category', description: 'Türlere göre keşfet' },
  { href: '/kitaplarim', label: 'Kitaplarım', shortLabel: 'Kitaplarım', icon: 'books', description: 'Eserlerin ve taslakların' },
  { href: '/etkinlikler', label: 'Etkinlikler', shortLabel: 'Etkinlik', icon: 'calendar', description: 'Yarışmalar ve duyurular' },
  { href: '/siralama', label: 'Sıralama', shortLabel: 'Sıralama', icon: 'ranking', description: 'En popüler yazarlar' },
];

export const CREATE_ITEMS = [
  {
    href: '/kitap-ekle',
    label: 'Kitap Yaz',
    description: 'Yeni bir hikayeye başla',
    icon: 'write',
    tone: 'brand',
  },
  {
    href: '/alinti-ekle',
    label: 'Alıntı Paylaş',
    description: 'Sevdiğin bir sözü paylaş',
    icon: 'quote',
    tone: 'neutral',
  },
  {
    href: '/pano-ekle',
    label: 'Pano Oluştur',
    description: 'Düşüncelerini paylaş',
    icon: 'pin',
    tone: 'neutral',
  },
  {
    href: '/kitap-ekle?tur=sesli',
    label: 'Sesli Kitap',
    description: 'Podcast tarzı eser oluştur',
    icon: 'mic',
    tone: 'amber',
    badge: 'Premium',
  },
  {
    href: '/kitap-ekle?tur=resimli',
    label: 'Resimli Kitap',
    description: 'Görsellerle eser oluştur',
    icon: 'image',
    tone: 'violet',
  },
];

export const CREATE_TONES = {
  brand: 'bg-red-600 text-white shadow-md shadow-red-600/25',
  neutral: 'bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-200',
  amber: 'bg-amber-100 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300',
  violet: 'bg-violet-100 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300',
};

export function isNavActive(pathname, href) {
  const path = href.split('?')[0];
  if (path === '/') return pathname === '/';
  return pathname === path || pathname.startsWith(`${path}/`);
}
