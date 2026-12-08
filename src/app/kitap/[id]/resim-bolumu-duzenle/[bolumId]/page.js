'use client';

import { use, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';

import PictureBookImagesEditor from '@/components/PictureBookImagesEditor';
import { supabase } from '@/lib/supabase';
import { normalizeParagraphKeys } from '@/lib/chapterContent';
import {
  buildPictureBookContent,
  getPictureBookErrorMessage,
  parsePictureBookContent
} from '@/lib/pictureBook';

export default function ResimBolumuDuzenle({ params }) {
  const { id, bolumId } = use(params);
  const router = useRouter();
  const [book, setBook] = useState(null);
  const [title, setTitle] = useState('');
  const [images, setImages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    async function loadChapter() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.replace('/giris');
        return;
      }

      const [{ data: chapter, error }] = await Promise.all([
        supabase
          .from('chapters')
          .select('id, title, content, paragraph_keys, books(id, title, cover_url, book_type, user_id, user_email, co_author_id, co_author_status)')
          .eq('id', bolumId)
          .eq('book_id', id)
          .single(),
      ]);

      if (error || !chapter?.books) {
        toast.error('Bölüm bulunamadı.');
        router.replace(`/kitap/${id}`);
        return;
      }

      if (chapter.books.book_type !== 'image') {
        router.replace(`/kitap/${id}/bolum-duzenle/${bolumId}`);
        return;
      }

      const { data: admin } = await supabase
        .from('announcement_admins')
        .select('user_email')
        .eq('user_email', user.email)
        .maybeSingle();
      const canEdit = chapter.books.user_id === user.id
        || chapter.books.user_email === user.email
        || (
          chapter.books.co_author_id === user.id
          && chapter.books.co_author_status === 'accepted'
        )
        || Boolean(admin);

      if (!canEdit) {
        toast.error('Bu bölümü düzenleme yetkin yok.');
        router.replace(`/kitap/${id}`);
        return;
      }

      // Her görselin yorum kimliği (paragraph key) korunur; sıralama
      // değişse bile yorumlar doğru görselle birlikte taşınır.
      const parsedImages = parsePictureBookContent(chapter.content);
      const keys = normalizeParagraphKeys(chapter.paragraph_keys, parsedImages.length);

      setBook(chapter.books);
      setTitle(chapter.title || '');
      setImages(parsedImages.map((image, index) => ({ ...image, key: keys[index] })));
      setLoading(false);
    }

    loadChapter();
  }, [bolumId, id, router]);

  async function updateChapter(event) {
    event.preventDefault();
    if (!title.trim()) {
      toast.error('Bölüm başlığını yazmalısın.');
      return;
    }
    if (!images.length) {
      toast.error('En az bir görsel eklemelisin.');
      return;
    }

    setUpdating(true);

    try {
      const { error } = await supabase
        .from('chapters')
        .update({
          title: title.trim(),
          content: buildPictureBookContent(images),
          paragraph_keys: images.map(image => image.key),
          word_count: 0,
          updated_at: new Date()
        })
        .eq('id', bolumId)
        .eq('book_id', id);

      if (error) throw error;

      toast.success('Resimli bölüm güncellendi.');
      router.push(`/kitap/${id}/bolum/${bolumId}`);
      router.refresh();
    } catch (error) {
      console.error(error);
      toast.error(getPictureBookErrorMessage(error, 'Bölüm güncellenemedi'));
    } finally {
      setUpdating(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#080808] text-4xl font-black text-white/10">
        YÜKLENİYOR
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#080808] px-4 py-24 text-white md:px-6">
      <div className="mx-auto max-w-3xl">
        <header className="mb-10 text-center">
          <span className="mb-4 inline-flex rounded-full bg-amber-400 px-3 py-1 text-[9px] font-black uppercase tracking-widest text-black">
            Resimli Kitap
          </span>
          <h1 className="text-4xl font-black tracking-tighter">Resimli Bölümü Düzenle</h1>
          <p className="mt-3 text-[10px] font-black uppercase tracking-[0.28em] text-white/35">
            {book.title}
          </p>
        </header>

        <form
          onSubmit={updateChapter}
          className="space-y-7 rounded-[2.5rem] border border-white/10 bg-[#111] p-6 shadow-2xl md:p-10"
        >
          <div>
            <label className="mb-3 ml-3 block text-[9px] font-black uppercase tracking-widest text-white/40">
              Bölüm Başlığı
            </label>
            <input
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="w-full rounded-2xl border border-white/10 bg-white/5 p-5 font-bold text-white outline-none transition-colors focus:border-red-500"
            />
          </div>

          <PictureBookImagesEditor bookId={id} images={images} onChange={setImages} />

          <p className="ml-3 text-[10px] font-bold text-amber-300/70">
            Bir görseli silersen o görsele yapılan yorumlar bölümde artık gösterilmez.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => router.back()}
              className="h-14 rounded-full bg-white/5 text-[10px] font-black uppercase tracking-widest text-white/45 hover:bg-white/10"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={updating}
              className="h-14 rounded-full bg-red-600 text-[10px] font-black uppercase tracking-widest shadow-xl shadow-red-600/25 hover:bg-red-500 disabled:opacity-50"
            >
              {updating ? 'Kaydediliyor...' : 'Değişiklikleri Kaydet'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
