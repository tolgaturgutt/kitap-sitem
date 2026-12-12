import BookDetailClient from './BookDetailClient';
import { getBookData } from '@/lib/serverData';

export async function generateMetadata({ params }) {
  const { id } = await params;
  const data = await getBookData(id);
  const book = data?.book;
  if (!book || book.is_draft) return { title: 'Kitap Detayı | KitapLab' };

  const author = data.authorProfile?.username || book.username;
  const description = (book.summary || '').replace(/\s+/g, ' ').trim().slice(0, 160);

  return {
    title: `${book.title} | KitapLab`,
    description: description || `${book.title} — @${author} tarafından KitapLab'da.`,
    openGraph: {
      title: book.title,
      description: description || undefined,
      images: book.cover_url ? [{ url: book.cover_url }] : undefined,
      type: 'book',
    },
  };
}

export default async function KitapDetayPage({ params }) {
  const { id } = await params;
  const initialData = await getBookData(id);
  return <BookDetailClient key={id} id={id} initialData={initialData} />;
}
