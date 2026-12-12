'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import Link from 'next/link';
import toast from 'react-hot-toast';
import YorumAlani from '@/components/YorumAlani';
import { useRouter } from 'next/navigation';
import Username from '@/components/Username';
import BookCoverImage from '@/components/BookCoverImage';
import { createLibraryAddNotification } from '@/lib/notifications';
import { getYouTubeEmbedUrl } from '@/lib/youtube';
import NavIcon from '@/components/NavIcon';

// --- YARDIMCI: SAYI FORMATLAMA ---
function formatNumber(num) {
  if (!num) return 0;
  if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
  return num;
}

function formatAudioDuration(value) {
  const totalSeconds = Number(value) || 0;
  if (totalSeconds < 60) return `${totalSeconds} sn`;

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  return hours > 0 ? `${hours} sa ${minutes} dk` : `${minutes} dk`;
}

const EMPTY_BOOK_STATE = { 
    book: null, 
    authorProfile: null,
    coAuthorProfile: null,
    coAuthorIsAdmin: false,
    chapters: [], 
    stats: { 
      views: 0, 
      votes: 0, 
      follows: 0, 
      comments: 0,
      chapters: 0,
      words: 0,
      duration: 0
    }, 
    isFollowing: false, 
    user: null,
    isAdmin: false,
    authorIsAdmin: false
};

export default function KitapDetay({ id, initialData = null }) {
  const router = useRouter();

  // Sunucudan gelen veri varsa sayfa beklemeden açılır; kullanıcıya özel
  // kısımlar (kütüphane, taslaklar, yetkiler) aşağıdaki effect ile tazelenir.
  const [data, setData] = useState(initialData || EMPTY_BOOK_STATE);
  const [loading, setLoading] = useState(!initialData);
  const [reorderMode, setReorderMode] = useState(false);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [summaryOverflowing, setSummaryOverflowing] = useState(false);
  const [playingTrailerUrl, setPlayingTrailerUrl] = useState(null);
  const summaryRef = useRef(null);

  useEffect(() => {
    const summaryElement = summaryRef.current;
    if (!summaryElement) return;

    const measureSummary = () => {
      setSummaryOverflowing(summaryElement.scrollHeight > 120);
    };

    measureSummary();
    const resizeObserver = new ResizeObserver(measureSummary);
    resizeObserver.observe(summaryElement);

    return () => resizeObserver.disconnect();
  }, [data.book?.summary]);

  useEffect(() => {
    async function fetchAll() {
      // 1. TUR: Birbirine bağlı olmayan sorguları aynı anda gönder.
      const loadChapters = async () => {
        const result = await supabase.from('chapters')
          .select('id, title, is_draft, order_no, views, word_count, audio_duration_seconds, image_count')
          .eq('book_id', id)
          .order('order_no', { ascending: true });
        if (!result.error) return result.data;
        // image_count kolonu henüz yoksa (migration çalışmadıysa) eski sorguya dön.
        const fallback = await supabase.from('chapters')
          .select('id, title, is_draft, order_no, views, word_count, audio_duration_seconds')
          .eq('book_id', id)
          .order('order_no', { ascending: true });
        return fallback.data;
      };

      const [
        { data: { user } },
        { data: book, error: bookError },
        chapters,
        { count: follows },
      ] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from('books').select('*').eq('id', id).single(),
        loadChapters(),
        supabase.from('follows').select('*', { count: 'exact', head: true }).eq('book_id', id),
      ]);

      if (bookError || !book) {
        setLoading(false);
        return;
      }

      // 2. TUR: Kitaba bağlı sorgular (yazar, ortak yazar, takip durumu) paralel.
      const loadAuthorProfile = async () => {
        // GARANTİ YÖNTEM - Hibrit Sistem: id → username → email
        if (book.user_id) {
          const { data: pId } = await supabase.from('profiles').select('*').eq('id', book.user_id).maybeSingle();
          if (pId) return pId;
        }
        if (book.username) {
          const { data: pUser } = await supabase.from('profiles').select('*').eq('username', book.username).maybeSingle();
          if (pUser) return pUser;
        }
        if (book.user_email) {
          const { data: pEmail } = await supabase.from('profiles').select('*').eq('email', book.user_email).maybeSingle();
          if (pEmail) return pEmail;
        }
        return null;
      };

      const loadCoAuthorProfile = async () => {
        if (!book.co_author_id || book.co_author_status !== 'accepted') return null;
        const { data: coProfile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', book.co_author_id)
          .maybeSingle();
        return coProfile || null;
      };

      const loadFollowing = async () => {
        if (!user) return false;
        const { data: f } = await supabase.from('follows').select('*').eq('book_id', id).eq('user_email', user.email).maybeSingle();
        return !!f;
      };

      const [authorProfile, coAuthorProfile, following] = await Promise.all([
        loadAuthorProfile(),
        loadCoAuthorProfile(),
        loadFollowing(),
      ]);

      // 3. TUR: Yazar / ortak yazar / ben admin miyim? Tek sorguda.
      const targetEmail = authorProfile?.email || book.user_email;
      const coAuthorEmail = coAuthorProfile?.email;
      const emailsToCheck = [...new Set([targetEmail, coAuthorEmail, user?.email].filter(Boolean))];
      let adminEmailSet = new Set();
      if (emailsToCheck.length) {
        const { data: adminRows } = await supabase
          .from('announcement_admins')
          .select('user_email')
          .in('user_email', emailsToCheck);
        adminEmailSet = new Set((adminRows || []).map(row => row.user_email));
      }
      const authorIsAdmin = Boolean(targetEmail && adminEmailSet.has(targetEmail));
      const coAuthorIsAdmin = Boolean(coAuthorEmail && adminEmailSet.has(coAuthorEmail));
      const adminStatus = Boolean(user?.email && adminEmailSet.has(user.email));

      // Kullanıcı yazar veya admin değilse, sadece yayındaki bölümleri göster
      let filteredChapters = chapters || [];
      const willBeAuthor = user && book.user_email === user.email;
      const willBeAdmin = adminStatus;
      
      if (!willBeAuthor && !willBeAdmin) {
        filteredChapters = filteredChapters.filter(c => !c.is_draft);
      }
      
      // --- İSTATİSTİKLER (Sadece yayında olan bölümler) ---
      const publishedChapters = filteredChapters.filter(c => !c.is_draft);
      
      const totalViews = publishedChapters.reduce((acc, curr) => acc + (Number(curr.views) || 0), 0) || 0;
      
      const totalWords = publishedChapters.reduce((acc, curr) => {
        return acc + (curr.word_count || 0);
      }, 0) || 0;
      const totalDuration = publishedChapters.reduce((acc, curr) => {
        return acc + (Number(curr.audio_duration_seconds) || 0);
      }, 0) || 0;
      const totalImages = publishedChapters.reduce((acc, curr) => {
        return acc + (Number(curr.image_count) || 0);
      }, 0) || 0;

      setData({ 
        book, 
        authorProfile,
        coAuthorProfile,
        coAuthorIsAdmin,
        chapters: filteredChapters, 
        stats: { 
          views: totalViews, 
          votes: book.total_votes || 0,
          follows: follows || 0,
          // ✅ Doğrudan books tablosundaki 'total_comment_count' verisini alıyoruz:
          comments: book.total_comment_count || 0, 
          chapters: publishedChapters.length,
          words: totalWords,
          duration: totalDuration,
          images: totalImages
        },
        isFollowing: following, 
        user,
        isAdmin: adminStatus,
        authorIsAdmin: authorIsAdmin
      });
      setLoading(false);
    }
    fetchAll();
  }, [id]);

  // --- BÖLÜM TASLAĞA ATMA ---
  async function handleToggleChapterDraft(chapterId) {
    const chapter = data.chapters.find(c => c.id === chapterId);
    if (!chapter) return;

    const newDraftStatus = !chapter.is_draft;
    let error = null;
    let firstPublication = false;

    if (newDraftStatus) {
      const result = await supabase
        .from('chapters')
        .update({ is_draft: true })
        .eq('id', chapterId);
      error = result.error;
    } else {
      const result = await supabase.rpc('publish_chapter', {
        target_chapter_id: Number(chapterId)
      });
      error = result.error;
      firstPublication = result.data === true;
    }

    if (error) {
      toast.error("Hata: " + error.message);
    } else {
      setData(prev => ({
        ...prev,
        chapters: prev.chapters.map(c => 
          c.id === chapterId ? { ...c, is_draft: newDraftStatus } : c
        )
      }));
      
      if (newDraftStatus) {
        toast.success("📝 Bölüm taslağa alındı");
      } else {
        toast.success(
          firstPublication
            ? "🌍 Bölüm yayınlandı, takipçilere bildirim gönderildi"
            : "🌍 Bölüm yeniden yayına alındı"
        );
      }
    }
  }

  // --- BÖLÜM SIRALAMA FONKSİYONLARI ---
  async function moveChapter(index, direction) {
    const newIndex = direction === 'up' ? index - 1 : index + 1;
    
    if (newIndex < 0 || newIndex >= data.chapters.length) return;

    const newChapters = [...data.chapters];
    [newChapters[index], newChapters[newIndex]] = [newChapters[newIndex], newChapters[index]];

    // Yeni sıra numaralarını ata
    const updatedChapters = newChapters.map((chapter, idx) => ({
      ...chapter,
      order_no: idx + 1
    }));

    setData(prev => ({ ...prev, chapters: updatedChapters }));

    const toastId = toast.loading('Sıralama kaydediliyor...');
    try {
      const updates = updatedChapters.map(chapter => 
        supabase
          .from('chapters')
          .update({ order_no: chapter.order_no })
          .eq('id', chapter.id)
      );

      await Promise.all(updates);
      toast.remove(toastId);
    } catch (error) {
      toast.error('Hata: ' + error.message, { id: toastId });
    }
  }

  async function handleToggleDraft() {
   if (!canEdit) return; // canEdit zaten ortak yazarı kapsıyor

    const newStatus = !data.book.is_draft; 
    const { error } = await supabase.from('books').update({ is_draft: newStatus }).eq('id', id);

    if (error) {
      toast.error("Hata: " + error.message);
    } else {
      setData(prev => ({ ...prev, book: { ...prev.book, is_draft: newStatus } }));
      if (newStatus) toast.success("Kitap TASLAĞA alındı. Artık sadece sen görebilirsin. 🔒");
      else toast.success("Kitap YAYINA alındı. Herkes görebilir. 🌍");
    }
  }

  async function handleToggleCompleted() {
   if (!canEdit) return; // canEdit zaten ortak yazarı kapsıyor

    const newStatus = !data.book.is_completed;
    const { error } = await supabase.from('books').update({ is_completed: newStatus }).eq('id', id);

    if (error) {
      toast.error("Hata: " + error.message);
    } else {
      setData(prev => ({ ...prev, book: { ...prev.book, is_completed: newStatus } }));
    }
  }

  async function handleToggleEditorsChoice() {
    if (!data.isAdmin) return;
    const newStatus = !data.book.is_editors_choice;
    const { error } = await supabase.from('books').update({ is_editors_choice: newStatus }).eq('id', id);
    if (error) {
      toast.error("İşlem başarısız: " + error.message);
    } else {
      setData(prev => ({ ...prev, book: { ...prev.book, is_editors_choice: newStatus } }));
    }
  }

  async function handleToggleHomeFeatured() {
    if (!data.isAdmin) return;
    const nextBookId = data.book.is_home_featured ? null : Number(id);
    const { error } = await supabase.rpc('set_home_featured_book', {
      target_book_id: nextBookId
    });

    if (error) {
      toast.error('Günün kitabı seçilemedi: ' + error.message);
      return;
    }

    setData(prev => ({
      ...prev,
      book: { ...prev.book, is_home_featured: Boolean(nextBookId) }
    }));
    toast.success(nextBookId ? 'Günün kitabı seçildi.' : 'Günün kitabı kaldırıldı.');
  }

  async function handleLibrary() {
     if (!data.user) return toast.error("Giriş yapmalısın.");
     if (data.isFollowing) {
       await supabase.from('follows').delete().eq('book_id', id).eq('user_email', data.user.email);
       setData(prev => ({ ...prev, isFollowing: false, stats: { ...prev.stats, follows: prev.stats.follows - 1 } }));
     } else {
       const { error } = await supabase
         .from('follows')
         .insert([{ book_id: id, user_email: data.user.email }]);

       if (error) {
         toast.error('Kütüphaneye eklenemedi.');
         return;
       }

       setData(prev => ({ ...prev, isFollowing: true, stats: { ...prev.stats, follows: prev.stats.follows + 1 } }));
       await createLibraryAddNotification(id);
     }
  }

 async function handleDeleteBook() {
    if (!window.confirm('DİKKAT: Bu kitabı ve bağlı her şeyi silmek üzeresin. Emin misin?')) return;
    const toastId = toast.loading('Silme işlemi başlatıldı...');
    
    try {
      // 1. Önce bağlantılı alt verileri temizle (Foreign Key hatalarını önlemek için)
      await supabase.from('chapters').delete().eq('book_id', id);
      await supabase.from('comments').delete().eq('book_id', id);
      await supabase.from('book_votes').delete().eq('book_id', id);
      await supabase.from('follows').delete().eq('book_id', id);
      await supabase.from('notifications').delete().eq('book_id', id);
      
      // 2. ASIL KİTABI SİL VE HATAYI YAKALA
      const { error } = await supabase.from('books').delete().eq('id', id);
      
      if (error) {
        toast.error('Ana kitap kaydı silinemedi: ' + error.message, { id: toastId });
      } else {
        toast.remove(toastId);
        router.push('/profil'); 
      }
    } catch (error) {
      toast.error(error.message, { id: toastId, duration: 6000 });
    }
  }

  async function handleDeleteChapter(chapterId) {
    if (!window.confirm('Bu bölümü silmek istediğinden emin misin?')) return;
    try {
      await supabase.from('comments').delete().eq('chapter_id', chapterId);
      await supabase.from('chapters').delete().eq('id', chapterId);
      setData(prev => ({
        ...prev,
        chapters: prev.chapters.filter(c => c.id !== chapterId),
        stats: { ...prev.stats, chapters: prev.stats.chapters - 1 }
      }));
    } catch (error) {
      toast.error('Hata: ' + error.message);
    }
  }

  if (loading) return <BookDetailSkeleton />;

  if (!data.book) {
    return (
      <div data-kl className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
        <NavIcon name="books" className="mb-4 h-12 w-12 text-gray-300 dark:text-gray-700" />
        <h1 className="font-display text-2xl font-bold text-gray-900 dark:text-white">Eser bulunamadı</h1>
        <p className="mt-2 text-sm text-gray-500">Bu kitap kaldırılmış ya da bağlantı hatalı olabilir.</p>
        <Link href="/" className="kl-press mt-6 rounded-full bg-red-600 px-6 py-3 text-sm font-bold text-white shadow-glow">
          Ana sayfaya dön
        </Link>
      </div>
    );
  }

  const isAuthor = data.user && data.book.user_email === data.user.email;
  // YENİ: Onaylanmış ortak yazar mı?
  const isCoAuthor = data.user && data.book.co_author_id === data.user.id && data.book.co_author_status === 'accepted';
  // canEdit artık ikisini de kapsıyor
  const canEdit = isAuthor || isCoAuthor || data.isAdmin;
  const isAudiobook = data.book.book_type === 'audio';
  const isPictureBook = data.book.book_type === 'image';
  const trailerEmbedUrl = getYouTubeEmbedUrl(data.book.trailer_url);
  const trailerPlaying = playingTrailerUrl === trailerEmbedUrl;

  const visibleChapters = canEdit
    ? data.chapters
    : data.chapters.filter(c => !c.is_draft);

  const isHidden = (visibleChapters.length === 0 || data.book.is_draft) && !canEdit;

  if (isHidden) {
    return (
      <div data-kl className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
        <span className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gray-100 dark:bg-white/5">
          <NavIcon name="write" className="h-8 w-8 text-gray-400" />
        </span>
        <h1 className="font-display text-2xl font-bold text-gray-900 dark:text-white md:text-3xl">
          {data.book.is_draft ? 'Yazar düzenlemesinde' : 'Henüz yayında değil'}
        </h1>
        <p className="mt-2 max-w-sm text-sm text-gray-500">
          {data.book.is_draft
            ? 'Bu eser şu an taslak aşamasında. Yazar yayına aldığında görebilirsin.'
            : 'Yazar bu esere henüz bölüm eklemedi.'}
        </p>
        <Link href="/" className="kl-press mt-6 rounded-full bg-gray-900 px-6 py-3 text-sm font-bold text-white dark:bg-white dark:text-gray-900">
          Ana sayfaya dön
        </Link>
      </div>
    );
  }

  const displayAuthorName = data.authorProfile?.username || data.book.username;
  const displayAuthorAvatar = data.authorProfile?.avatar_url;
  const firstChapter = visibleChapters.find(c => !c.is_draft) || visibleChapters[0];
  const typeLabel = isAudiobook ? 'Sesli kitap' : isPictureBook ? 'Resimli kitap' : 'Kitap';

  const stats = [
    { label: 'Okunma', value: formatNumber(data.stats.views), icon: 'eye' },
    { label: 'Beğeni', value: formatNumber(data.stats.votes), icon: 'heart' },
    { label: 'Kütüphanede', value: formatNumber(data.stats.follows), icon: 'library' },
    { label: 'Yorum', value: formatNumber(data.stats.comments), icon: 'comment' },
    { label: isAudiobook ? 'Ses bölümü' : 'Bölüm', value: formatNumber(data.stats.chapters), icon: 'books' },
    {
      label: isAudiobook ? 'Toplam süre' : isPictureBook ? 'Görsel' : 'Kelime',
      value: isAudiobook
        ? formatAudioDuration(data.stats.duration)
        : isPictureBook
          ? formatNumber(data.stats.images)
          : formatNumber(data.stats.words),
      icon: isAudiobook ? 'mic' : isPictureBook ? 'image' : 'write',
    },
  ];

  const toolButton =
    'kl-press inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold transition-colors';

  const renderPerson = (href, name, avatar, isAdminFlag, isPremium, role) => (
    <Link href={href} className="group flex items-center gap-2.5 rounded-full bg-white/10 py-1 pl-1 pr-4 backdrop-blur-md transition-colors hover:bg-white/20">
      <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-white/20 text-xs font-bold uppercase text-white">
        {avatar && avatar.includes('http') ? (
          <img src={avatar} className="h-full w-full object-cover" alt="" />
        ) : (
          (name || 'U')[0]
        )}
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block text-[13px] font-semibold text-white">
          <Username username={name} isAdmin={isAdminFlag} isPremium={isPremium} />
        </span>
        <span className="block text-[11px] text-white/60">{role}</span>
      </span>
    </Link>
  );

  return (
    <div data-kl className="pb-16">
      {/* ===== HERO ===== */}
      <section className="relative -mt-2 overflow-hidden md:-mt-4">
        {/* bulanık kapak arka planı */}
        <div className="absolute inset-0">
          <div className="absolute inset-0 scale-125 opacity-70 blur-3xl saturate-150">
            <BookCoverImage src={data.book.cover_url} alt="" fill sizes="100vw" className="object-cover" />
          </div>
          <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/70 to-[color:var(--kl-bg)]" />
          <div className="absolute inset-0 bg-gradient-to-r from-black/60 via-transparent to-transparent" />
        </div>

        <div className="relative mx-auto flex max-w-6xl flex-col items-center gap-6 px-4 pb-10 pt-8 text-center md:flex-row md:items-end md:gap-10 md:px-8 md:pb-14 md:pt-16 md:text-left">
          {/* KAPAK */}
          <div className="relative w-40 shrink-0 sm:w-48 md:w-60 lg:w-64">
            <div className="relative aspect-[2/3] overflow-hidden rounded-2xl bg-white/5 shadow-[0_40px_80px_-24px_rgba(0,0,0,0.8)] ring-1 ring-white/10">
              <BookCoverImage
                src={data.book.cover_url}
                alt={data.book.title}
                fill
                sizes="(max-width: 768px) 200px, 260px"
                className="object-cover"
                fallbackClassName="text-sm italic"
              />
              <div className="pointer-events-none absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-black/30 via-white/10 to-transparent" />
            </div>
            {data.book.is_editors_choice && (
              <span className="absolute -right-3 -top-3 flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-300 to-amber-500 px-3 py-1.5 text-[11px] font-bold text-black shadow-lg shadow-amber-500/40">
                <NavIcon name="crown" className="h-3.5 w-3.5" strokeWidth={2.2} />
                Editörün seçimi
              </span>
            )}
          </div>

          {/* BİLGİ */}
          <div className="min-w-0 flex-1 text-white">
            <div className="mb-3 flex flex-wrap items-center justify-center gap-1.5 md:justify-start">
              <span className="rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold backdrop-blur-md">{typeLabel}</span>
              {data.book.category && (
                <span className="rounded-full bg-red-500/90 px-3 py-1 text-[11px] font-semibold">{data.book.category}</span>
              )}
              {data.book.is_completed && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/90 px-3 py-1 text-[11px] font-semibold">
                  <NavIcon name="check" className="h-3 w-3" strokeWidth={2.6} /> Tamamlandı
                </span>
              )}
              {data.book.is_draft && (
                <span className="rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold backdrop-blur-md">Taslak</span>
              )}
            </div>

            <h1 className="font-display text-3xl font-extrabold leading-[1.05] tracking-tight drop-shadow-lg sm:text-4xl md:text-5xl lg:text-6xl">
              {data.book.title}
            </h1>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 md:justify-start">
              {renderPerson(
                `/yazar/${displayAuthorName}`,
                displayAuthorName,
                displayAuthorAvatar,
                data.authorIsAdmin,
                data.authorProfile?.role === 'premium',
                'Yazar'
              )}
              {data.coAuthorProfile &&
                renderPerson(
                  `/yazar/${data.coAuthorProfile.username}`,
                  data.coAuthorProfile.username,
                  data.coAuthorProfile.avatar_url,
                  data.coAuthorIsAdmin,
                  data.coAuthorProfile.role === 'premium',
                  'Ortak yazar'
                )}
            </div>

            {/* İSTATİSTİKLER */}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-white/80 md:justify-start">
              {stats.map(stat => (
                <span key={stat.label} className="inline-flex items-center gap-1.5" title={stat.label}>
                  <NavIcon name={stat.icon} className="h-4 w-4 text-white/50" />
                  <span className="font-semibold text-white">{stat.value}</span>
                  <span className="hidden text-white/60 sm:inline">{stat.label.toLowerCase()}</span>
                </span>
              ))}
            </div>

            {/* ANA BUTONLAR */}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3 md:justify-start">
              {firstChapter && (
                <Link
                  href={`/kitap/${id}/bolum/${firstChapter.id}`}
                  className="kl-press inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-bold text-gray-900 shadow-xl transition-transform hover:scale-[1.03]"
                >
                  <NavIcon name="play" className="h-4 w-4" />
                  {isAudiobook ? 'Dinlemeye başla' : 'Okumaya başla'}
                </Link>
              )}
              <button
                onClick={handleLibrary}
                className={`kl-press inline-flex items-center gap-2 rounded-full px-6 py-3.5 text-sm font-bold backdrop-blur-md transition-colors ${
                  data.isFollowing
                    ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40'
                    : 'bg-white/15 text-white ring-1 ring-white/20 hover:bg-white/25'
                }`}
              >
                <NavIcon name={data.isFollowing ? 'check' : 'bookmark'} className="h-4 w-4" strokeWidth={2.2} />
                {data.isFollowing ? 'Kütüphanende' : 'Kütüphaneye ekle'}
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 md:px-8">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
          {/* SOL SÜTUN */}
          <div className="min-w-0 space-y-8">
            {/* ÖZET */}
            {data.book.summary && (
              <section className="rounded-3xl border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] p-6 md:p-8">
                <h2 className="mb-3 font-display text-lg font-bold text-gray-900 dark:text-white">Hikaye hakkında</h2>
                <div className="relative">
                  <p
                    ref={summaryRef}
                    className="whitespace-pre-wrap text-[15px] leading-relaxed text-gray-600 transition-all duration-300 dark:text-gray-300"
                    style={{ maxHeight: summaryExpanded ? 'none' : '120px', overflow: 'hidden' }}
                  >
                    {data.book.summary}
                  </p>
                  {summaryOverflowing && !summaryExpanded && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[color:var(--kl-surface)] to-transparent" />
                  )}
                </div>
                {summaryOverflowing && (
                  <button
                    onClick={() => setSummaryExpanded(!summaryExpanded)}
                    className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-red-500 transition-colors hover:text-red-400"
                  >
                    {summaryExpanded ? 'Daha az göster' : 'Devamını oku'}
                    <NavIcon name="chevronDown" className={`h-4 w-4 transition-transform ${summaryExpanded ? 'rotate-180' : ''}`} />
                  </button>
                )}
              </section>
            )}

            {/* FRAGMAN */}
            {trailerEmbedUrl && (
              <section className="overflow-hidden rounded-3xl border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)]">
                <div className="flex items-center gap-3 px-6 py-4">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-red-600 text-white">
                    <NavIcon name="play" className="h-4 w-4" />
                  </span>
                  <h2 className="font-display text-lg font-bold text-gray-900 dark:text-white">Kitap fragmanı</h2>
                </div>
                <div className="aspect-video w-full bg-black">
                  {trailerPlaying ? (
                    <iframe
                      src={`${trailerEmbedUrl}&autoplay=1`}
                      title={`${data.book.title} kitap fragmanı`}
                      className="h-full w-full"
                      referrerPolicy="strict-origin-when-cross-origin"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPlayingTrailerUrl(trailerEmbedUrl)}
                      className="group relative flex h-full w-full items-center justify-center overflow-hidden text-white"
                      aria-label={`${data.book.title} kitap fragmanını oynat`}
                    >
                      <div className="absolute inset-0 scale-110 opacity-40 blur-2xl">
                        <BookCoverImage src={data.book.cover_url} alt="" fill sizes="600px" className="object-cover" />
                      </div>
                      <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-red-600 shadow-glow transition-transform group-hover:scale-110 group-active:scale-95">
                        <NavIcon name="play" className="h-6 w-6" />
                      </span>
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* BÖLÜMLER */}
            <section>
              <div className="mb-4 flex items-end justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-red-500">İçindekiler</p>
                  <h2 className="font-display text-2xl font-bold text-gray-900 dark:text-white">
                    {isAudiobook ? 'Ses bölümleri' : isPictureBook ? 'Resimli bölümler' : 'Bölümler'}
                    <span className="ml-2 text-base font-medium text-gray-400">{visibleChapters.length}</span>
                  </h2>
                </div>
                {canEdit && visibleChapters.length > 1 && (
                  <button
                    onClick={() => setReorderMode(!reorderMode)}
                    className={`${toolButton} ${
                      reorderMode
                        ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                        : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-white/10 dark:text-gray-200 dark:hover:bg-white/15'
                    }`}
                  >
                    {reorderMode ? 'Sıralamayı bitir' : 'Sırayı değiştir'}
                  </button>
                )}
              </div>

              <div className="overflow-hidden rounded-3xl border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)]">
                {visibleChapters.length === 0 ? (
                  <div className="px-6 py-16 text-center">
                    <NavIcon name="write" className="mx-auto mb-3 h-8 w-8 text-gray-300 dark:text-gray-600" />
                    <p className="text-sm font-medium text-gray-500">
                      {isAudiobook ? 'Henüz ses bölümü eklenmemiş' : 'Henüz bölüm eklenmemiş'}
                    </p>
                  </div>
                ) : (
                  <ol className="divide-y divide-[color:var(--kl-border)]">
                    {visibleChapters.map((c, idx) => (
                      <li key={c.id} className="group">
                        {reorderMode ? (
                          <div className="flex items-center gap-4 px-4 py-3 md:px-6">
                            <span className="w-8 shrink-0 text-center font-display text-lg font-bold tabular-nums text-gray-300 dark:text-gray-600">
                              {String(c.order_no).padStart(2, '0')}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-semibold text-gray-900 dark:text-white">{c.title}</p>
                              {c.is_draft && <span className="text-xs text-gray-500">Taslak</span>}
                            </div>
                            <div className="flex gap-1.5">
                              <button
                                onClick={() => moveChapter(idx, 'up')}
                                disabled={idx === 0}
                                aria-label="Yukarı taşı"
                                className="flex h-10 w-10 items-center justify-center rounded-xl bg-gray-100 text-gray-700 transition-colors hover:bg-red-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-gray-100 disabled:hover:text-gray-700 dark:bg-white/10 dark:text-gray-200"
                              >
                                <NavIcon name="chevronDown" className="h-4 w-4 rotate-180" />
                              </button>
                              <button
                                onClick={() => moveChapter(idx, 'down')}
                                disabled={idx === visibleChapters.length - 1}
                                aria-label="Aşağı taşı"
                                className="flex h-10 w-10 items-center justify-center rounded-xl bg-gray-100 text-gray-700 transition-colors hover:bg-red-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-gray-100 disabled:hover:text-gray-700 dark:bg-white/10 dark:text-gray-200"
                              >
                                <NavIcon name="chevronDown" className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <Link
                              href={`/kitap/${id}/bolum/${c.id}`}
                              className={`flex items-center gap-4 px-4 py-4 transition-colors hover:bg-gray-50 dark:hover:bg-white/[0.03] md:px-6 ${
                                c.is_draft ? 'opacity-60' : ''
                              }`}
                            >
                              <span className="w-8 shrink-0 text-center font-display text-lg font-bold tabular-nums text-gray-300 transition-colors group-hover:text-red-500 dark:text-gray-600">
                                {String(c.order_no).padStart(2, '0')}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <h3 className="truncate text-[15px] font-semibold text-gray-900 transition-colors group-hover:text-red-500 dark:text-white">
                                    {c.title}
                                  </h3>
                                  {c.is_draft && (
                                    <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-500 dark:bg-white/10">
                                      Taslak
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 flex items-center gap-3 text-xs text-gray-500">
                                  <span className="inline-flex items-center gap-1">
                                    <NavIcon name={isAudiobook ? 'mic' : 'eye'} className="h-3.5 w-3.5" />
                                    {c.views || 0} {isAudiobook ? 'dinleme' : 'okuma'}
                                  </span>
                                  {isPictureBook && Number(c.image_count) > 0 && (
                                    <span className="inline-flex items-center gap-1">
                                      <NavIcon name="image" className="h-3.5 w-3.5" />
                                      {c.image_count} görsel
                                    </span>
                                  )}
                                </p>
                              </div>
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500 transition-all group-hover:bg-red-600 group-hover:text-white dark:bg-white/5">
                                <NavIcon name="play" className="h-3.5 w-3.5" />
                              </span>
                            </Link>

                            {canEdit && (
                              <div className="flex flex-wrap gap-1.5 px-4 pb-3 md:px-6 md:pl-[4.5rem]">
                                <button
                                  onClick={() => handleToggleChapterDraft(c.id)}
                                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                                    c.is_draft
                                      ? 'bg-sky-500/10 text-sky-500 hover:bg-sky-500/20'
                                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-white/5 dark:text-gray-300'
                                  }`}
                                >
                                  {c.is_draft ? 'Yayınla' : 'Taslağa al'}
                                </button>
                                <Link
                                  href={isAudiobook
                                    ? `/kitap/${id}/ses-bolumu-duzenle/${c.id}`
                                    : isPictureBook
                                      ? `/kitap/${id}/resim-bolumu-duzenle/${c.id}`
                                      : `/kitap/${id}/bolum-duzenle/${c.id}`}
                                  className="rounded-full bg-gray-100 px-3 py-1 text-[11px] font-semibold text-gray-600 transition-colors hover:bg-gray-200 dark:bg-white/5 dark:text-gray-300"
                                >
                                  Düzenle
                                </Link>
                                <button
                                  onClick={() => handleDeleteChapter(c.id)}
                                  className="rounded-full bg-red-500/10 px-3 py-1 text-[11px] font-semibold text-red-500 transition-colors hover:bg-red-500/20"
                                >
                                  Sil
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </section>

            {/* YORUMLAR */}
            <section>
              <div className="mb-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-red-500">Okurlar ne diyor?</p>
                <h2 className="font-display text-2xl font-bold text-gray-900 dark:text-white">
                  Yorumlar
                  <span className="ml-2 text-base font-medium text-gray-400">{data.stats.comments}</span>
                </h2>
              </div>
              <YorumAlani type="book" targetId={id} bookId={id} />
            </section>
          </div>

          {/* SAĞ SÜTUN */}
          <aside className="order-first space-y-4 lg:order-none lg:sticky lg:top-24 lg:self-start">
            <div className="hidden grid-cols-3 gap-2 rounded-3xl border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] p-4 lg:grid">
              {stats.map(stat => (
                <div key={stat.label} className="rounded-2xl bg-gray-50 px-2 py-3 text-center dark:bg-white/[0.03]">
                  <p className="font-display text-lg font-bold tabular-nums text-gray-900 dark:text-white">{stat.value}</p>
                  <p className="mt-0.5 text-[10px] font-medium text-gray-500">{stat.label}</p>
                </div>
              ))}
            </div>

            {(canEdit || data.isAdmin) && (
              <div className="rounded-3xl border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] p-4">
                <p className="mb-3 px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-400">
                  {canEdit ? 'Yazar araçları' : 'Yönetici'}
                </p>
                <div className="grid gap-2">
                  {canEdit && (
                    <>
                      <Link
                        href={isAudiobook
                          ? `/kitap/${id}/ses-bolumu-ekle`
                          : isPictureBook
                            ? `/kitap/${id}/resim-bolumu-ekle`
                            : `/kitap/${id}/bolum-ekle`}
                        className={`${toolButton} bg-red-600 text-white shadow-glow hover:bg-red-500`}
                      >
                        <NavIcon name="plus" className="h-4 w-4" strokeWidth={2.4} />
                        {isAudiobook ? 'Ses bölümü ekle' : isPictureBook ? 'Resimli bölüm ekle' : 'Yeni bölüm ekle'}
                      </Link>
                      <Link
                        href={`/kitap-duzenle/${id}`}
                        className={`${toolButton} bg-gray-100 text-gray-800 hover:bg-gray-200 dark:bg-white/10 dark:text-gray-100 dark:hover:bg-white/15`}
                      >
                        <NavIcon name="settings" className="h-4 w-4" />
                        Kitabı düzenle
                      </Link>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={handleToggleDraft}
                          className={`${toolButton} ${
                            data.book.is_draft
                              ? 'bg-sky-600 text-white hover:bg-sky-500'
                              : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-white/10 dark:text-gray-200 dark:hover:bg-white/15'
                          }`}
                        >
                          {data.book.is_draft ? 'Yayınla' : 'Taslağa çek'}
                        </button>
                        <button
                          onClick={handleToggleCompleted}
                          className={`${toolButton} ${
                            data.book.is_completed
                              ? 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-white/10 dark:text-gray-200 dark:hover:bg-white/15'
                              : 'bg-emerald-600 text-white hover:bg-emerald-500'
                          }`}
                        >
                          {data.book.is_completed ? 'Devam ediyor' : 'Final yap'}
                        </button>
                      </div>
                    </>
                  )}

                  {data.isAdmin && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={handleToggleEditorsChoice}
                        className={`${toolButton} ${
                          data.book.is_editors_choice
                            ? 'bg-amber-400 text-black hover:bg-amber-300'
                            : 'bg-amber-400/10 text-amber-600 hover:bg-amber-400/20 dark:text-amber-300'
                        }`}
                      >
                        {data.book.is_editors_choice ? 'Seçkiden çıkar' : 'Editör seçimi'}
                      </button>
                      <button
                        onClick={handleToggleHomeFeatured}
                        className={`${toolButton} ${
                          data.book.is_home_featured
                            ? 'bg-red-600 text-white hover:bg-red-500'
                            : 'bg-red-500/10 text-red-500 hover:bg-red-500/20'
                        }`}
                      >
                        {data.book.is_home_featured ? 'Günün kitabı ✓' : 'Günün kitabı'}
                      </button>
                    </div>
                  )}

                  {canEdit && (
                    <button
                      onClick={handleDeleteBook}
                      className={`${toolButton} mt-1 text-red-500 hover:bg-red-500/10`}
                    >
                      <NavIcon name="trash" className="h-4 w-4" />
                      Kitabı sil
                    </button>
                  )}
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}

function BookDetailSkeleton() {
  return (
    <div data-kl className="pb-16" aria-busy="true" aria-label="Kitap yükleniyor">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 px-4 pb-10 pt-8 md:flex-row md:items-end md:gap-10 md:px-8 md:pt-16">
        <div className="kl-skeleton aspect-[2/3] w-40 rounded-2xl sm:w-48 md:w-60 lg:w-64" />
        <div className="w-full flex-1 space-y-4">
          <div className="kl-skeleton mx-auto h-5 w-40 rounded-full md:mx-0" />
          <div className="kl-skeleton mx-auto h-12 w-3/4 rounded-xl md:mx-0" />
          <div className="kl-skeleton mx-auto h-9 w-48 rounded-full md:mx-0" />
          <div className="kl-skeleton mx-auto h-12 w-64 rounded-full md:mx-0" />
        </div>
      </div>
      <div className="mx-auto max-w-6xl space-y-3 px-4 md:px-8">
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="kl-skeleton h-16 rounded-2xl" />
        ))}
      </div>
    </div>
  );
}

export { BookDetailSkeleton };
