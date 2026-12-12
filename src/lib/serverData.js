// Sunucu tarafı veri katmanı.
// Herkese açık veriler sunucuda çekilir ve kısa süre önbellekte tutulur;
// sayfa tarayıcıya veriyle birlikte, beklemeden gelir.
// Kullanıcıya özel şeyler (kütüphane, taslaklar, bildirimler) yine tarayıcıda yüklenir.
import { createClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import { fetchHomePublicData } from '@/lib/homeData';
import { fetchBookPublicData } from '@/lib/bookData';
import { fetchCategoryData } from '@/lib/categoryData';

const REVALIDATE_SECONDS = 60;

function createServerSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

// Sunucuda bir hata olursa sayfa bozulmaz: null döner, tarayıcı veriyi kendisi çeker.
async function safely(label, task) {
  try {
    const client = createServerSupabase();
    if (!client) return null;
    return await task(client);
  } catch (error) {
    console.error(`[serverData] ${label} yüklenemedi:`, error?.message || error);
    return null;
  }
}

export const getHomeData = unstable_cache(
  () => safely('ana sayfa', (client) => fetchHomePublicData(client)),
  ['kitaplab-home-v1'],
  { revalidate: REVALIDATE_SECONDS, tags: ['home'] }
);

export const getBookData = unstable_cache(
  (id) => safely(`kitap ${id}`, (client) => fetchBookPublicData(client, id)),
  ['kitaplab-book-v1'],
  { revalidate: REVALIDATE_SECONDS, tags: ['book'] }
);

export const getCategoryData = unstable_cache(
  (slug) => safely(`kategori ${slug}`, (client) => fetchCategoryData(client, slug)),
  ['kitaplab-category-v1'],
  { revalidate: REVALIDATE_SECONDS, tags: ['category'] }
);

export const getCategories = unstable_cache(
  () =>
    safely('kategoriler', async (client) => {
      const { data, error } = await client
        .from('categories')
        .select('id,name,slug,image_url,priority')
        .eq('is_active', true)
        .order('priority', { ascending: false });
      if (error) throw error;
      return data || [];
    }),
  ['kitaplab-categories-v1'],
  { revalidate: 300, tags: ['categories'] }
);
