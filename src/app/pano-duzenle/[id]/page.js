'use client';

import { useEffect, useState, use } from 'react';
import PageSkeleton from '@/components/PageSkeleton';
import { supabase } from '@/lib/supabase';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import Username from '@/components/Username';
import BookCoverImage from '@/components/BookCoverImage';
import imageCompression from 'browser-image-compression';
import AdminPanoDuration, { applyPanoDuration, expiryToDuration } from '@/components/AdminPanoDuration';

export const dynamic = 'force-dynamic';

export default function PanoDuzenle({ params }) {
  const { id } = use(params);
  const router = useRouter();
  
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [selectedBook, setSelectedBook] = useState(null);
  const [selectedChapter, setSelectedChapter] = useState(null);
  
  const [books, setBooks] = useState([]);
  const [chapters, setChapters] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showBookDropdown, setShowBookDropdown] = useState(false);
  const [saving, setSaving] = useState(false);
  const [adminEmails, setAdminEmails] = useState([]);
  const [panoImageUrl, setPanoImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [hasPoll, setHasPoll] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [pollAllowsMultiple, setPollAllowsMultiple] = useState(false);
  const [duration, setDuration] = useState({ days: 1, forever: false });
  const [initialDuration, setInitialDuration] = useState({ days: 1, forever: false });

  useEffect(() => {
    async function init() {
      const { data: { user: activeUser } } = await supabase.auth.getUser();
      if (!activeUser) { router.push('/giris'); return; }
      setUser(activeUser);

      // A) PANOYU ÇEK
      const { data: pano, error } = await supabase
        .from('panolar')
        .select('*')
        .eq('id', id)
        .single();

      if (error || !pano) {
        toast.error('Pano bulunamadı!');
        router.push('/profil');
        return;
      }

      // B) YETKİ KONTROLÜ
      const { data: adminList } = await supabase.from('announcement_admins').select('user_email');
      const emails = adminList?.map(a => a.user_email) || [];
      setAdminEmails(emails);

      const isAdmin = emails.includes(activeUser.email);
      const isOwner = pano.user_email === activeUser.email;

      if (!isOwner && !isAdmin) {
        toast.error('Bu panoyu düzenleme yetkin yok!');
        router.push('/');
        return;
      }

      // C) FORMU DOLDUR
      setTitle(pano.title);
      setContent(pano.content);
      const currentDuration = expiryToDuration(pano);
      setDuration(currentDuration);
      setInitialDuration(currentDuration);
      setPanoImageUrl(pano.image_url || '');

      if (pano.poll_question) {
        const { data: existingPollOptions, error: pollError } = await supabase.rpc('get_pano_poll', {
          p_pano_id: pano.id
        });

        if (pollError) {
          // Anket kilitli ve sadece gösteriliyor; yüklenemezse düzenlemeyi engelleme.
          console.error('Pano poll load error:', pollError);
        }

        const optionLabels = (pollError ? [] : existingPollOptions || []).map(option => option.label);
        setHasPoll(true);
        setPollQuestion(pano.poll_question);
        setPollOptions(optionLabels.length >= 2 ? optionLabels : ['', '']);
        setPollAllowsMultiple(Boolean(pano.poll_allows_multiple));
      }

     // D) KİTAPLARI GETİR - ✅ KENDİ KİTAPLARI + ORTAK YAZAR OLDUĞU KİTAPLARI GETİR
      let { data: allBooks } = await supabase
        .from('books')
        .select('id, title, cover_url, user_email, username, chapters(id, is_draft)')
        .eq('is_draft', false)
        // 👇 DEĞİŞEN KISIM: Ya sahibi benim, ya da onaylanmış ortak yazarım
        .or(`user_id.eq.${activeUser.id},and(co_author_id.eq.${activeUser.id},co_author_status.eq.accepted)`)
        .order('title');
      // Hayalet Filtresi: Bölümü olmayanları at
      if (allBooks) {
        allBooks = allBooks.filter(book => book.chapters?.some(chapter => !chapter.is_draft));

        // Admin başkasının panosunu düzenliyorsa panonun kitabı admin'in kendi
        // kitap listesinde olmaz. Kitabı ayrıca çekip listeye ekle; aksi halde
        // kitap seçili görünmez, kaydetme kilitlenir veya kitap bağlantısı silinir.
        if (isAdmin && pano.book_id && !allBooks.some(book => book.id === pano.book_id)) {
          const { data: panoBook } = await supabase
            .from('books')
            .select('id, title, cover_url, user_email, username')
            .eq('id', pano.book_id)
            .maybeSingle();
          if (panoBook) allBooks = [panoBook, ...allBooks];
        }

        // Profil resimlerini ekle
        const booksWithProfiles = await Promise.all(
          allBooks.map(async (book) => {
            const { data: authorProfile } = await supabase
              .from('profiles')
              .select('avatar_url')
              .eq('email', book.user_email)
              .single();
            return {
              ...book,
              avatar_url: authorProfile?.avatar_url || null,
              is_admin: emails.includes(book.user_email)
            };
          })
        );
        setBooks(booksWithProfiles);

        // E) MEVCUT KİTABI SEÇİLİ YAP
        const currentBook = booksWithProfiles.find(b => b.id === pano.book_id);
        if (currentBook) {
          setSelectedBook(currentBook);
          setSearchQuery(currentBook.title);
          
          // F) BÖLÜMLERİ GETİR VE SEÇİLİ BÖLÜMÜ AYARLA
          const { data: chapData } = await supabase
            .from('chapters')
            .select('id, title, order_no') 
            .eq('book_id', currentBook.id)
            .eq('is_draft', false)
            .order('order_no', { ascending: true });
            
          setChapters(chapData || []);

          if (pano.chapter_id) {
            const currentChapter = chapData?.find(c => c.id === pano.chapter_id);
            setSelectedChapter(currentChapter || null);
          }
        }
      }
      setLoading(false);
    }
    init();
  }, [id, router]);

  useEffect(() => {
    async function getChapters() {
      if (!selectedBook) {
        setChapters([]);
        setSelectedChapter(null);
        return;
      }

      const { data } = await supabase
        .from('chapters')
        .select('id, title, order_no') 
        .eq('book_id', selectedBook.id)
        .eq('is_draft', false)
        .order('order_no', { ascending: true });
      
      setChapters(data || []);
    }
    if (selectedBook) getChapters();
  }, [selectedBook]);

  const filteredBooks = books.filter(b => 
    b.title.toLowerCase().includes(searchQuery.toLowerCase())
  );
  const isAdmin = Boolean(user?.email && adminEmails.includes(user.email));

  function normalizePollOptions(values = []) {
    return values.map(value => value.trim()).filter(value => value.length > 0);
  }


  async function handlePanoImageUpload(e) {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    if (!selectedBook && !isAdmin) {
      e.target.value = '';
      toast.error('Pano görseli eklemek için önce bir kitap seçmelisin!');
      return;
    }

    if (!file.type.startsWith('image/')) {
      toast.error('Sadece görsel yükleyebilirsin!');
      return;
    }

    setUploadingImage(true);
    const toastId = toast.loading('Görsel yükleniyor...');

    try {
      const compressedFile = await imageCompression(file, {
        maxSizeMB: 0.35,
        maxWidthOrHeight: 1200,
        useWebWorker: false,
        fileType: 'image/jpeg',
        initialQuality: 0.75
      });

      const fileName = `${user.id}-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`;
      const filePath = `panolar/${fileName}`;
      const { error: uploadError } = await supabase.storage
        .from('images')
        .upload(filePath, compressedFile, {
          cacheControl: '31536000',
          contentType: 'image/jpeg',
          upsert: false
        });

      if (uploadError) {
        toast.error('Görsel yüklenemedi!', { id: toastId });
        return;
      }

      const { data: { publicUrl } } = supabase.storage.from('images').getPublicUrl(filePath);
      setPanoImageUrl(publicUrl);
      toast.remove(toastId);
    } catch (error) {
      console.error('Pano image upload error:', error);
      toast.error('Görsel işlenirken hata oluştu!', { id: toastId });
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  }

  function getPanoSaveErrorMessage(error) {
    const errorText = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`.toLowerCase();
    if (errorText.includes('pano_book_required')) {
      return 'Pano paylaşmak için önce yayınlanmış kitabını seçmelisin.';
    }
    if (errorText.includes('pano_poll_')) {
      return error?.message || 'Anket bilgileri kaydedilemedi. Soruyu ve seçenekleri kontrol et.';
    }

    const schemaNeedsUpdate =
      error?.code === '42703' ||
      error?.code === 'PGRST204' ||
      error?.code === '23502' ||
      errorText.includes('image_url') ||
      errorText.includes('book_id') ||
      errorText.includes('null value') ||
      errorText.includes('update_pano_with_poll');

    if (schemaNeedsUpdate) {
      return 'Veritabanı güncellemesi eksik: pano anket düzenleme migrationı çalışmalı.';
    }

    return error?.message ? `Hata: ${error.message}` : 'Hata oluştu!';
  }

  async function handleUpdate(e) {
    e.preventDefault();

    if (!title.trim()) { toast.error('Başlık gerekli!'); return; }
    if (!content.trim()) { toast.error('İçerik gerekli!'); return; }
    if (!selectedBook && !isAdmin) {
      toast.error('Panoyu güncellemek için bir kitap seçmelisin!');
      return;
    }
    if (!selectedBook && !panoImageUrl && !hasPoll) {
      toast.error('Kitapsız admin panosu için bir görsel veya anket eklemelisin!');
      return;
    }


    setSaving(true);
    const toastId = toast.loading('Pano güncelleniyor...');

    const { error } = await supabase.rpc('update_pano_with_poll', {
      p_pano_id: id,
      p_title: title.trim(),
      p_content: content.trim(),
      p_book_id: selectedBook?.id || null,
      p_chapter_id: selectedBook ? selectedChapter?.id || null : null,
      p_image_url: panoImageUrl || null,
      // Anketler kilitli: sunucu anket alanlarını yok sayar.
      p_has_poll: hasPoll,
      p_question: null,
      p_allows_multiple: null,
      p_options: []
    });

    if (error) {
      console.error('Pano update error:', error);
      toast.error(getPanoSaveErrorMessage(error), { id: toastId });
      setSaving(false);
    } else {
      const durationChanged = duration.days !== initialDuration.days || duration.forever !== initialDuration.forever;
      if (isAdmin && durationChanged) {
        const durationError = await applyPanoDuration(supabase, id, duration.days, duration.forever, { force: true });
        if (durationError) toast.error('Pano güncellendi ama süresi ayarlanamadı.');
      }
      toast.remove(toastId);
      router.push('/profil');
    }
  }

  if (loading) return (
    <PageSkeleton variant="list" />
  );

  return (
    <div className="min-h-screen py-20 px-4 md:px-6 bg-[#fafafa] dark:bg-black">
      
      <div className="max-w-4xl mx-auto">
        <div className="mb-8">
          <h1 className="text-4xl md:text-5xl font-black uppercase tracking-tighter dark:text-white mb-2">
            ✏️ Panoyu Düzenle
          </h1>
          <p className="text-gray-500 dark:text-gray-400 text-sm">
            Mevcut panon üzerinde değişiklikler yapabilirsin.
          </p>
        </div>

        <form onSubmit={handleUpdate} className="bg-white dark:bg-white/5 rounded-[3rem] border dark:border-white/10 p-8 md:p-12 space-y-6">
          
          {/* BAŞLIK */}
          <div>
            <label className="block text-xs font-black uppercase tracking-widest text-gray-600 dark:text-gray-400 mb-3">
              Başlık *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Panonun başlığı..."
              className="w-full p-4 bg-gray-50 dark:bg-black border dark:border-white/10 rounded-2xl text-base outline-none focus:border-blue-600 transition-colors"
              maxLength={150}
            />
            <p className="text-xs text-gray-400 mt-2">{title.length}/150</p>
          </div>

          {/* İÇERİK */}
          <div>
            <label className="block text-xs font-black uppercase tracking-widest text-gray-600 dark:text-gray-400 mb-3">
              İçerik *
            </label>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Düşüncelerini buraya yaz..."
              className="w-full p-4 bg-gray-50 dark:bg-black border dark:border-white/10 rounded-2xl text-base outline-none focus:border-blue-600 transition-colors min-h-[200px] resize-none"
            />
            <p className="text-xs text-gray-400 mt-2">{content.length} karakter</p>
          </div>

          {/* ANKET */}
          {hasPoll && (
            <div className="rounded-3xl border border-purple-200 bg-purple-50/60 p-5 dark:border-purple-900/40 dark:bg-purple-900/10">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-black uppercase tracking-widest text-purple-700 dark:text-purple-300">📊 Anket</p>
                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Yayınlanan anketler değiştirilemez. Panonun diğer bilgilerini düzenleyebilirsin.</p>
                </div>
                <span className="shrink-0 rounded-full bg-purple-100 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-purple-700 dark:bg-purple-500/10 dark:text-purple-300">🔒 Kilitli</span>
              </div>
              <div className="mt-4 space-y-2 border-t border-purple-200 pt-4 dark:border-purple-900/40">
                <p className="text-sm font-black dark:text-white">{pollQuestion}</p>
                {normalizePollOptions(pollOptions).map((option, index) => (
                  <div key={index} className="rounded-xl border bg-white p-3 text-sm text-gray-700 dark:border-white/10 dark:bg-black dark:text-gray-300">
                    {option}
                  </div>
                ))}
                <p className="text-[11px] text-gray-500">
                  {pollAllowsMultiple ? 'Birden fazla seçenek seçilebilir.' : 'Yalnızca bir seçenek seçilebilir.'}
                </p>
              </div>
            </div>
          )}

          <div>
              <label className="block text-xs font-black uppercase tracking-widest text-gray-600 dark:text-gray-400 mb-3">
                Pano Görseli {selectedBook || hasPoll ? '(Opsiyonel)' : isAdmin ? '*' : '(Önce kitap seç)'}
              </label>
              <div className={`relative overflow-hidden rounded-2xl border-2 border-dashed p-5 ${
                !selectedBook && !isAdmin
                  ? 'border-gray-200 bg-gray-50 opacity-60 dark:border-white/10 dark:bg-white/5'
                  : 'border-blue-200 bg-blue-50/50 dark:border-blue-900/40 dark:bg-blue-900/10'
              }`}>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePanoImageUpload}
                  disabled={uploadingImage || saving || (!selectedBook && !isAdmin)}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
                />
                {panoImageUrl ? (
                  <div className="flex items-center gap-4">
                    <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gray-200 p-1 dark:bg-white/10">
                      <BookCoverImage
                        src={panoImageUrl}
                        alt="Pano görseli"
                        className="h-auto max-h-full w-auto max-w-full rounded-lg object-contain"
                        objectFit="contain"
                      />
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-black dark:text-white">Görsel seçildi</p>
                      <p className="text-xs text-gray-500 mt-1">Panoda kitap kapağı yerine bu görsel gösterilir.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPanoImageUrl('')}
                      className="relative z-10 text-red-600 hover:text-red-700 font-black text-sm"
                    >
                      Kaldır
                    </button>
                  </div>
                ) : (
                  <div className="text-center py-4">
                    <p className="text-2xl mb-2">+</p>
                    <p className="text-[10px] font-black uppercase tracking-widest text-blue-600">
                      {uploadingImage
                        ? 'Yükleniyor...'
                        : !selectedBook && !isAdmin
                          ? 'Önce kitap seç'
                          : 'Tek görsel ekle'}
                    </p>
                    <p className="text-xs text-gray-400 mt-2">
                      {!selectedBook && !isAdmin
                        ? 'Kitabını seçtikten sonra özel pano görseli ekleyebilirsin.'
                        : !selectedBook && hasPoll
                          ? 'Anket panosu için görsel eklemek zorunda değilsin.'
                        : 'Özel görsel eklemezsen panoda kitabının kapağı gösterilir.'}
                    </p>
                  </div>
                )}
              </div>
          </div>

          {/* KİTAP SEÇİMİ */}
          <div className="relative">
            <label className="block text-xs font-black uppercase tracking-widest text-gray-600 dark:text-gray-400 mb-3">
              Kitap Seç {isAdmin ? '(Opsiyonel)' : '*'} {selectedBook && '✓'}
            </label>
            
            <div className="relative">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setShowBookDropdown(true)}
                placeholder="Kitaplarından ara..."
                className="w-full p-4 bg-gray-50 dark:bg-black border dark:border-white/10 rounded-2xl text-base outline-none focus:border-blue-600 transition-colors"
              />
              
              {showBookDropdown && (
                <div className="absolute top-full left-0 right-0 mt-2 bg-white dark:bg-gray-900 border dark:border-white/10 rounded-2xl shadow-2xl max-h-80 overflow-y-auto z-50">
                  {filteredBooks.length === 0 ? (
                    <div className="p-4 text-center text-gray-400 text-sm">
                      {books.length === 0 ? 'Henüz hiç kitabın yok' : 'Kitap bulunamadı'}
                    </div>
                  ) : (
                    filteredBooks.map(book => (
                      <button
                        key={book.id}
                        type="button"
                        onClick={() => {
                          setSelectedBook(book);
                          setSearchQuery(book.title);
                          setShowBookDropdown(false);
                          setSelectedChapter(null);
                        }}
                        className="w-full flex items-center gap-4 p-4 hover:bg-gray-50 dark:hover:bg-white/5 transition-colors text-left border-b dark:border-white/5 last:border-0"
                      >
                        <div className="w-10 h-10 rounded-full overflow-hidden bg-gray-100 dark:bg-white/10 flex items-center justify-center font-black text-sm shrink-0">
                          {book.avatar_url ? (
                            <img src={book.avatar_url} className="w-full h-full object-cover" alt="" />
                          ) : (
                            book.user_email[0].toUpperCase()
                          )}
                        </div>
                        <div className="w-12 h-16 rounded-lg overflow-hidden bg-gray-100 dark:bg-white/10 shrink-0">
                          <BookCoverImage src={book.cover_url} alt={book.title} className="w-full h-full object-cover" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-sm truncate dark:text-white">{book.title}</p>
                          <div className="text-xs mt-1">
                            <Username username={book.username} isAdmin={book.is_admin} />
                          </div>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* SEÇİLEN KİTAP KARTI */}
            {selectedBook && (
              <div className="mt-4 flex items-center gap-4 p-4 bg-blue-50 dark:bg-blue-900/10 border border-blue-200 dark:border-blue-900/30 rounded-2xl animate-in fade-in slide-in-from-top-2">
                <div className="w-16 h-24 rounded-lg overflow-hidden bg-gray-100 dark:bg-white/10 shrink-0">
                  <BookCoverImage src={selectedBook.cover_url} alt={selectedBook.title} className="w-full h-full object-cover" />
                </div>
                <div className="flex-1">
                  <p className="font-bold dark:text-white">{selectedBook.title}</p>
                  <div className="text-xs text-gray-500 mt-1">
                    <Username username={selectedBook.username} isAdmin={selectedBook.is_admin} />
                  </div>
                  <p className="text-xs text-gray-500 mt-1">Seçildi ✓</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBook(null);
                    setSearchQuery('');
                    setSelectedChapter(null);
                    if (!isAdmin) {
                      setPanoImageUrl('');
                    }
                  }}
                  className="text-red-600 hover:text-red-700 font-black text-sm"
                >
                  Değiştir
                </button>
              </div>
            )}
          </div>

          {/* BÖLÜM SEÇİMİ */}
          {selectedBook && chapters.length > 0 && (
            <div>
              <label className="block text-xs font-black uppercase tracking-widest text-gray-600 dark:text-gray-400 mb-3">
                Bölüm Seç (Opsiyonel)
              </label>
              <select
                value={selectedChapter?.id || ''}
                onChange={(e) => {
                  const chapterId = parseInt(e.target.value);
                  const chapter = chapters.find(c => c.id === chapterId);
                  setSelectedChapter(chapter || null);
                }}
                className="w-full p-4 bg-gray-50 dark:bg-black border dark:border-white/10 rounded-2xl text-base outline-none focus:border-blue-600 transition-colors"
              >
                <option value="">Bölüm seçme (tüm kitap için)</option>
                {chapters.map(ch => (
                  <option key={ch.id} value={ch.id}>
                    Bölüm {ch.order_no}: {ch.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isAdmin && (
            <AdminPanoDuration days={duration.days} forever={duration.forever} onChange={setDuration} />
          )}

          {/* BUTONLAR */}
          <div className="flex gap-4 pt-4">
            <button
              type="button"
              onClick={() => router.back()}
              className="flex-1 py-4 bg-gray-100 dark:bg-white/5 text-gray-600 dark:text-gray-400 rounded-2xl font-black uppercase text-sm hover:bg-gray-200 dark:hover:bg-white/10 transition-colors"
              disabled={saving}
            >
              İptal
            </button>
            <button
              type="submit"
              className="flex-[2] py-4 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black uppercase text-sm shadow-lg shadow-blue-600/30 transition-all disabled:opacity-50"
              disabled={
                saving ||
                uploadingImage ||
                !title.trim() ||
                !content.trim() ||
                (!selectedBook && !isAdmin) ||
                (!selectedBook && isAdmin && !panoImageUrl && !hasPoll)
              }
            >
              {saving ? 'Güncelleniyor...' : '💾 Panoyu Güncelle'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
