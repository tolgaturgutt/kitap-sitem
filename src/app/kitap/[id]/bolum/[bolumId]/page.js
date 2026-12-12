import ReaderClient from './ReaderClient';
import { getChapterData } from '@/lib/serverData';

export async function generateMetadata({ params }) {
  const { id, bolumId } = await params;
  const data = await getChapterData(id, bolumId);
  if (!data) return { title: 'Keyifli Okumalar | KitapLab' };
  return {
    title: `${data.chapter.title} · ${data.book.title} | KitapLab`,
    description: `${data.book.title} kitabının “${data.chapter.title}” bölümünü KitapLab'da oku.`,
  };
}

// Bölüm metni sunucuda hazırlanır; okur sayfayı açtığı anda metni görür.
export default async function BolumPage({ params }) {
  const { id, bolumId } = await params;
  const initialData = await getChapterData(id, bolumId);
  return <ReaderClient key={bolumId} id={id} bolumId={bolumId} initialData={initialData} />;
}
