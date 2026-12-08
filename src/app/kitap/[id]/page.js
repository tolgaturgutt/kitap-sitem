'use client';

import { useEffect, useRef, useState, use } from 'react';
import { supabase } from '@/lib/supabase';
import Link from 'next/link';
import toast from 'react-hot-toast';
import YorumAlani from '@/components/YorumAlani';
import { useRouter } from 'next/navigation';
import Username from '@/components/Username';
import BookCoverImage from '@/components/BookCoverImage';
import { createLibraryAddNotification } from '@/lib/notifications';
import { getYouTubeEmbedUrl } from '@/lib/youtube';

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

export default function KitapDetay({ params }) {
  const { id } = use(params);
  const router = useRouter(); 
  
  const [data, setData] = useState({ 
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
  });
  const [loading, setLoading] = useState(true);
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

  if (loading) return (
    <div className="py-40 flex justify-center items-center animate-pulse">
      <div className="text-5xl font-black tracking-tighter">
        <span className="text-black dark:text-white">Kitap</span>
        <span className="text-red-600">Lab</span>
      </div>
    </div>
  );
  
  if (!data.book) return <div className="py-20 text-center font-black">ESER BULUNAMADI</div>;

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
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#fafafa] dark:bg-[#080808] px-4">
        <div className="text-center">
          <span className="text-6xl block mb-6 animate-bounce">🚧</span>
          <h1 className="text-3xl font-black dark:text-white uppercase tracking-tighter mb-3">
            {data.book.is_draft ? 'Yazar Düzenlemesinde' : 'Henüz Yayında Değil'}
          </h1>
          <p className="text-gray-400 font-bold uppercase tracking-widest text-xs mb-8">
            {data.book.is_draft 
              ? 'Bu eser şu an taslak aşamasında. Yazar yayına aldığında görebilirsin.' 
              : 'Yazar bu esere henüz bölüm eklemedi.'}
          </p>
          <Link 
            href="/" 
            className="inline-block px-8 py-4 bg-black dark:bg-white text-white dark:text-black rounded-full font-black text-[10px] uppercase tracking-widest hover:scale-105 transition-transform"
          >
            Ana Sayfaya Dön
          </Link>
        </div>
      </div>
    );
  }

  const displayAuthorName = data.authorProfile?.username || data.book.username;
  const displayAuthorAvatar = data.authorProfile?.avatar_url;

  return (
    <div className="min-h-screen py-8 md:py-16 px-4 md:px-6 bg-[#fafafa] dark:bg-[#080808] transition-colors duration-1000">
      <div className="max-w-6xl mx-auto">
        
        {/* ÜST BÖLÜM */}
        <div className="grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)] sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)] lg:flex lg:flex-row gap-x-3 gap-y-4 sm:gap-x-4 lg:gap-12 mb-12 lg:mb-20 items-start">
          
          {/* KAPAK */}
          <div className="row-span-5 self-start w-full lg:w-80 shrink-0">
            <div className="relative aspect-[2/3] w-full rounded-2xl lg:rounded-[2.5rem] overflow-hidden shadow-xl lg:shadow-2xl border dark:border-white/5 bg-white dark:bg-black/20 lg:sticky top-24">
              <BookCoverImage
                src={data.book.cover_url}
                alt={data.book.title}
                className="w-full h-full object-cover"
                fallbackClassName="text-sm italic"
              />
              {data.book?.is_editors_choice && (
                <div className="hidden lg:block absolute top-0 right-0 m-4 z-20">
                  <span className="bg-yellow-500 text-black text-[10px] font-black px-4 py-2 rounded-full uppercase tracking-widest shadow-xl shadow-yellow-500/40 animate-pulse">
                    👑 Editörün Seçimi
                  </span>
                </div>
              )}
            </div>
          </div>
          
          {/* BİLGİLER */}
          <div className="contents lg:block lg:flex-1">
            <div className="col-start-2 row-start-1 min-w-0 space-y-2 lg:mb-6 lg:space-y-4">
              {isAudiobook && (
                <span className="inline-flex rounded-full bg-red-600 px-3 py-1 text-[8px] font-black uppercase tracking-widest text-white shadow-lg shadow-red-600/20">
                  🎧 Sesli Kitap
                </span>
              )}
              {isPictureBook && (
                <span className="inline-flex rounded-full bg-red-600 px-3 py-1 text-[8px] font-black uppercase tracking-widest text-white shadow-lg shadow-red-600/20">
                  🖼️ Resimli Kitap
                </span>
              )}
              <h1 className="min-w-0 break-words text-lg sm:text-2xl md:text-3xl lg:text-6xl font-black tracking-normal dark:text-white leading-tight uppercase">
                {data.book.title}
              </h1>

              <div className="flex flex-wrap items-center gap-1.5 lg:gap-3">
                {data.book.category && (
                  <span className="inline-block text-[7px] sm:text-[9px] lg:text-[10px] font-black uppercase text-red-600 bg-red-50 dark:bg-red-950/20 px-2 sm:px-3 lg:px-4 py-1 lg:py-1.5 rounded-full tracking-[0.12em] lg:tracking-[0.2em]">
                    {data.book.category}
                  </span>
                )}
                
                {data.book.is_completed && (
                  <span className="inline-block text-[7px] sm:text-[9px] lg:text-[10px] font-black uppercase text-green-600 bg-green-50 dark:bg-green-950/20 px-2 sm:px-3 lg:px-4 py-1 lg:py-1.5 rounded-full tracking-[0.12em] lg:tracking-[0.2em] border border-green-500/20 shadow-[0_0_15px_rgba(34,197,94,0.3)] animate-pulse">
                    ✅ TAMAMLANDI
                  </span>
                )}

                {data.book.is_editors_choice && (
                  <span className="inline-block lg:hidden text-[7px] sm:text-[9px] font-black uppercase text-yellow-700 bg-yellow-400 px-2 sm:px-3 py-1 rounded-full tracking-[0.12em] shadow-lg shadow-yellow-500/30">
                    👑 Editörün Seçimi
                  </span>
                )}

                {data.book.is_draft && (
                  <span className="inline-block text-[7px] sm:text-[9px] lg:text-[10px] font-black uppercase text-gray-600 bg-gray-100 dark:bg-white/10 px-2 sm:px-3 lg:px-4 py-1 lg:py-1.5 rounded-full tracking-[0.12em] lg:tracking-[0.2em] border border-gray-400/20">
                    🔒 TASLAK MODU
                  </span>
                )}
              </div>
            </div>
            
            <Link href={`/yazar/${displayAuthorName}`} className="col-start-2 row-start-3 flex items-center gap-3 lg:gap-4 mb-3 lg:mb-4 group w-fit">
              <div className="w-10 h-10 lg:w-14 lg:h-14 rounded-full bg-gray-100 dark:bg-white/5 overflow-hidden border-2 border-transparent group-hover:border-red-600 transition-all flex items-center justify-center font-black text-xs lg:text-sm uppercase">
                {displayAuthorAvatar && displayAuthorAvatar.includes('http') ? (
                  <img src={displayAuthorAvatar} className="w-full h-full object-cover" alt="" />
                ) : (
                  (displayAuthorName || 'U')[0]
                )}
              </div>
              <div>
                <p className="text-xs lg:text-sm font-black group-hover:text-red-600 transition-colors">
                 <Username 
  username={displayAuthorName} 
  isAdmin={data.authorIsAdmin} 
  isPremium={data.authorProfile?.role === 'premium'} 
/>
                </p>
                <p className="text-[8px] lg:text-[10px] text-gray-400 font-bold uppercase tracking-widest">Eser Sahibi</p>
              </div>
            </Link>

            {/* ORTAK YAZAR */}
            {data.coAuthorProfile && (
              <Link href={`/yazar/${data.coAuthorProfile.username}`} className="col-start-2 row-start-4 flex items-center gap-3 lg:gap-4 mb-3 lg:mb-10 group w-fit">
                <div className="w-10 h-10 lg:w-14 lg:h-14 rounded-full bg-gray-100 dark:bg-white/5 overflow-hidden border-2 border-transparent group-hover:border-red-600 transition-all flex items-center justify-center font-black text-xs lg:text-sm uppercase">
                  {data.coAuthorProfile.avatar_url ? (
                    <img src={data.coAuthorProfile.avatar_url} className="w-full h-full object-cover" alt="" />
                  ) : (
                    (data.coAuthorProfile.username || 'U')[0]
                  )}
                </div>
                <div>
                  <p className="text-xs lg:text-sm font-black group-hover:text-red-600 transition-colors">
                    <Username
                      username={data.coAuthorProfile.username}
                      isAdmin={data.coAuthorIsAdmin}
                      isPremium={data.coAuthorProfile.role === 'premium'}
                    />
                  </p>
                  <p className="text-[8px] lg:text-[10px] text-gray-400 font-bold uppercase tracking-widest">Ortak Yazar</p>
                </div>
              </Link>
            )}
            
            {/* İSTATİSTİKLER */}
            <div className="col-start-2 row-start-2 grid grid-cols-3 lg:grid-cols-6 gap-1.5 sm:gap-2 lg:gap-6 mb-0 lg:mb-10 bg-white dark:bg-white/5 p-2.5 sm:p-4 lg:p-8 rounded-2xl lg:rounded-[2rem] border dark:border-white/5">
              <div className="text-center">
                <p className="text-base sm:text-xl lg:text-3xl font-black dark:text-white mb-0.5 lg:mb-1">{formatNumber(data.stats.views)}</p>
                <p className="text-[6px] sm:text-[7px] lg:text-[9px] uppercase text-gray-400 font-black tracking-[0.08em] lg:tracking-widest flex items-center justify-center gap-0.5 sm:gap-1 leading-tight whitespace-nowrap"><span className="hidden sm:inline">👁️</span> Okunma</p>
              </div>
              
              <div className="text-center">
                <p className="text-base sm:text-xl lg:text-3xl font-black dark:text-white mb-0.5 lg:mb-1">{formatNumber(data.stats.votes)}</p>
                <p className="text-[6px] sm:text-[7px] lg:text-[9px] uppercase text-gray-400 font-black tracking-[0.08em] lg:tracking-widest flex items-center justify-center gap-0.5 sm:gap-1 leading-tight whitespace-nowrap"><span className="hidden sm:inline">❤️</span> Beğeni</p>
              </div>

              <div className="text-center">
                <p className="text-base sm:text-xl lg:text-3xl font-black dark:text-white mb-0.5 lg:mb-1">{formatNumber(data.stats.follows)}</p>
                <p className="text-[6px] sm:text-[7px] lg:text-[9px] uppercase text-gray-400 font-black tracking-[0.08em] lg:tracking-widest flex items-center justify-center gap-0.5 sm:gap-1 leading-tight whitespace-nowrap"><span className="hidden sm:inline">📚</span> Kitaplık</p>
              </div>
              
              <div className="text-center">
                <p className="text-base sm:text-xl lg:text-3xl font-black dark:text-white mb-0.5 lg:mb-1">{formatNumber(data.stats.comments)}</p>
                <p className="text-[6px] sm:text-[7px] lg:text-[9px] uppercase text-gray-400 font-black tracking-[0.08em] lg:tracking-widest flex items-center justify-center gap-0.5 sm:gap-1 leading-tight whitespace-nowrap"><span className="hidden sm:inline">💬</span> Yorum</p>
              </div>
              
              <div className="text-center">
                <p className="text-base sm:text-xl lg:text-3xl font-black dark:text-white mb-0.5 lg:mb-1">{formatNumber(data.stats.chapters)}</p>
                <p className="text-[6px] sm:text-[7px] lg:text-[9px] uppercase text-gray-400 font-black tracking-[0.08em] lg:tracking-widest flex items-center justify-center gap-0.5 sm:gap-1 leading-tight whitespace-nowrap"><span className="hidden sm:inline">📖</span> Bölüm</p>
              </div>
              
              <div className="text-center">
                <p className="text-base sm:text-xl lg:text-3xl font-black dark:text-white mb-0.5 lg:mb-1">
                  {isAudiobook
                    ? formatAudioDuration(data.stats.duration)
                    : isPictureBook
                      ? formatNumber(data.stats.images)
                      : formatNumber(data.stats.words)}
                </p>
                <p className="text-[6px] sm:text-[7px] lg:text-[9px] uppercase text-gray-400 font-black tracking-[0.08em] lg:tracking-widest flex items-center justify-center gap-0.5 sm:gap-1 leading-tight whitespace-nowrap">
                  <span className="hidden sm:inline">{isAudiobook ? '🎧' : isPictureBook ? '🖼️' : '✍️'}</span>
                  {isAudiobook ? 'Toplam Süre' : isPictureBook ? 'Görsel' : 'Kelime'}
                </p>
              </div>
            </div>

            <div className="col-span-2 lg:col-span-1 mb-8 lg:mb-10 p-5 lg:p-8 bg-white dark:bg-white/5 rounded-2xl lg:rounded-[2rem] border dark:border-white/5">
  <p 
    ref={summaryRef}
    className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed whitespace-pre-wrap transition-all duration-300"
    style={{ 
      fontFamily: 'Aptos, system-ui, -apple-system, sans-serif',
      maxHeight: summaryExpanded ? 'none' : '120px',
      overflow: 'hidden',
      position: 'relative'
    }}
  >
    {data.book.summary}
  </p>
  
  {data.book.summary && summaryOverflowing && (
    <button
      onClick={() => setSummaryExpanded(!summaryExpanded)}
      className="mt-4 text-[10px] font-black uppercase tracking-widest text-red-600 hover:text-red-700 transition-colors"
    >
      {summaryExpanded ? '↑ DAHA AZ GÖR' : '↓ DEVAMINI GÖR'}
    </button>
  )}
</div>
            {trailerEmbedUrl && (
              <section className="col-span-2 lg:col-span-1 mb-8 lg:mb-10 overflow-hidden rounded-2xl lg:rounded-[2rem] border border-red-600/15 bg-white shadow-xl dark:border-white/10 dark:bg-white/5">
                <div className="flex items-center gap-3 border-b border-gray-100 px-5 py-4 dark:border-white/10 lg:px-8">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-red-600 text-sm text-white">▶</span>
                  <div>
                    <h2 className="text-xs font-black uppercase tracking-widest dark:text-white">Kitap Fragmanı</h2>
                    <p className="text-[9px] font-bold text-gray-400">Oynatmak için videoya dokun</p>
                  </div>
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
                      className="group relative flex h-full w-full items-center justify-center overflow-hidden bg-gradient-to-br from-zinc-950 via-zinc-900 to-red-950 text-white"
                      aria-label={`${data.book.title} kitap fragmanını oynat`}
                    >
                      <div className="absolute inset-0 opacity-20 [background-image:radial-gradient(circle_at_center,rgba(239,68,68,0.7),transparent_55%)]" />
                      <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-red-600 text-2xl shadow-2xl shadow-red-600/40 transition-transform group-hover:scale-110 group-active:scale-95">
                        ▶
                      </span>
                      <span className="absolute bottom-5 text-[10px] font-black uppercase tracking-[0.2em] text-white/80">
                        Fragmanı Oynat
                      </span>
                    </button>
                  )}
                </div>
              </section>
            )}
            <div className="col-span-2 lg:col-span-1 flex flex-col sm:flex-row lg:flex-wrap gap-3 lg:gap-4">
               
               <button 
                 onClick={handleLibrary} 
                 className={`inline-flex items-center justify-center w-full sm:w-auto px-8 lg:px-10 py-3.5 lg:py-4 rounded-full font-black text-[10px] uppercase tracking-widest transition-all ${
                   data.isFollowing 
                     ? 'bg-gray-100 dark:bg-white/5 text-gray-400 border-2 border-gray-200 dark:border-white/10' 
                     : 'bg-black dark:bg-white text-white dark:text-black hover:bg-red-600 dark:hover:bg-red-600 dark:hover:text-white border-2 border-black dark:border-white'
                 }`}
               >
                 {data.isFollowing ? '📚 KÜTÜPHANEDE' : 'KÜTÜPHANEYE EKLE'}
               </button>
               
               {data.isAdmin && (
                 <button 
                   onClick={handleToggleEditorsChoice}
                   className={`inline-flex items-center justify-center w-full sm:w-auto px-8 lg:px-10 py-3.5 lg:py-4 rounded-full font-black text-[10px] uppercase tracking-widest transition-all shadow-lg ${
                     data.book.is_editors_choice 
                       ? 'bg-yellow-400 text-black hover:bg-yellow-500 shadow-yellow-500/50' 
                       : 'bg-gray-800 text-yellow-500 border border-yellow-500/30 hover:bg-gray-700 hover:text-yellow-400'
                   }`}
                 >
                   {data.book.is_editors_choice ? '👑 SEÇİLDİ (Kaldır)' : '👑 EDİTÖRÜN SEÇİMİ YAP'}
                 </button>
               )}

               {data.isAdmin && (
                 <button
                   onClick={handleToggleHomeFeatured}
                   className={`inline-flex items-center justify-center w-full sm:w-auto px-8 lg:px-10 py-3.5 lg:py-4 rounded-full font-black text-[10px] uppercase tracking-widest transition-all shadow-lg ${
                     data.book.is_home_featured
                       ? 'bg-red-700 text-white hover:bg-red-800 shadow-red-700/30'
                       : 'bg-stone-100 text-red-800 border border-red-800/30 hover:bg-red-50 dark:bg-stone-900 dark:text-red-300'
                   }`}
                 >
                   {data.book.is_home_featured ? 'GÜNÜN KİTABI (KALDIR)' : 'GÜNÜN KİTABI YAP'}
                 </button>
               )}
               
               {canEdit && (
                 <>
                   <button
                     onClick={handleToggleDraft}
                     className={`inline-flex items-center justify-center w-full sm:w-auto px-8 lg:px-10 py-3.5 lg:py-4 rounded-full font-black text-[10px] uppercase tracking-widest transition-all shadow-lg ${
                       data.book.is_draft
                         ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-blue-600/30 animate-pulse'
                         : 'bg-gray-800 text-gray-400 border border-white/10 hover:bg-gray-700 hover:text-white'
                     }`}
                   >
                     {data.book.is_draft ? '🌍 YAYINLA (CANLIYA AL)' : '🔒 TASLAĞA ÇEK (GİZLE)'}
                   </button>

                   <button
                     onClick={handleToggleCompleted}
                     className={`inline-flex items-center justify-center w-full sm:w-auto px-8 lg:px-10 py-3.5 lg:py-4 rounded-full font-black text-[10px] uppercase tracking-widest transition-all shadow-lg ${
                       data.book.is_completed
                         ? 'bg-gray-500 text-white hover:bg-gray-600'
                         : 'bg-green-600 text-white hover:bg-green-700 shadow-green-600/30'
                     }`}
                   >
                     {data.book.is_completed ? '✍️ DEVAM EDİYOR YAP' : '🏁 FİNAL YAP'}
                   </button>

                   <Link 
                     href={isAudiobook
                       ? `/kitap/${id}/ses-bolumu-ekle`
                       : isPictureBook
                         ? `/kitap/${id}/resim-bolumu-ekle`
                         : `/kitap/${id}/bolum-ekle`}
                    className="inline-flex items-center justify-center w-full sm:w-auto px-8 lg:px-10 py-3.5 lg:py-4 bg-gradient-to-r from-blue-600 to-blue-700 text-white rounded-full font-black text-[10px] uppercase tracking-widest shadow-lg shadow-blue-600/30 hover:shadow-blue-600/50 transition-all"
                   >
                     {isAudiobook ? '+ SES BÖLÜMÜ EKLE' : isPictureBook ? '+ RESİMLİ BÖLÜM EKLE' : '+ BÖLÜM EKLE'}
                   </Link>
                   
                   <Link 
                     href={`/kitap-duzenle/${id}`} 
                    className="inline-flex items-center justify-center w-full sm:w-auto px-8 lg:px-10 py-3.5 lg:py-4 bg-gray-600 text-white rounded-full font-black text-[10px] uppercase tracking-widest hover:bg-gray-700 transition-all"
                   >
                     ⚙️ DÜZENLE
                   </Link>
                   
                   <button
                     onClick={handleDeleteBook}
                    className="inline-flex items-center justify-center w-full sm:w-auto px-8 lg:px-10 py-3.5 lg:py-4 bg-red-600 text-white rounded-full font-black text-[10px] uppercase tracking-widest hover:bg-red-700 transition-all"
                   >
                     🗑️ KİTABI SİL
                   </button>
                 </>
               )}
            </div>
          </div>
        </div>

        {/* BÖLÜMLER LİSTESİ */}
        <div className="mb-32">
          <div className="flex items-center justify-between mb-10">
            <h2 className="text-3xl font-black dark:text-white uppercase tracking-tighter italic flex items-center gap-3">
              {isAudiobook ? '🎙️ Ses Bölümleri' : isPictureBook ? '🖼️ Resimli Bölümler' : '📖 Eserin Bölümleri'}
              <span className="text-sm text-gray-400 font-normal">({visibleChapters.length})</span>
            </h2>
            
            {canEdit && visibleChapters.length > 1 && (
              <button
                onClick={() => setReorderMode(!reorderMode)}
                className={`px-6 py-3 rounded-full font-black text-[10px] uppercase tracking-widest transition-all ${
                  reorderMode
                    ? 'bg-green-600 text-white hover:bg-green-700'
                    : 'bg-gray-200 dark:bg-white/10 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-white/20'
                }`}
              >
                {reorderMode ? '✅ SIRALAMA TAMAMLA' : '🔄 SIRAYI DEĞİŞTİR'}
              </button>
            )}
          </div>
          
          <div className="space-y-4">
            {visibleChapters.length === 0 ? (
              <div className="text-center py-20 bg-white dark:bg-white/5 rounded-[2rem] border dark:border-white/5">
                <span className="text-5xl block mb-4">📝</span>
                <p className="text-xl font-black text-gray-400">
                  {isAudiobook ? 'Henüz ses bölümü eklenmemiş' : 'Henüz bölüm eklenmemiş'}
                </p>
              </div>
            ) : (
              visibleChapters.map((c, idx) => (
                <div key={c.id} className="group">
                  
                  {/* SIRALAMA MODU */}
                  {reorderMode ? (
                    <div className="flex items-center gap-4 p-6 bg-white dark:bg-white/5 border-2 border-blue-500 dark:border-blue-400 rounded-[2rem]">
                      <div className="w-12 h-12 rounded-full bg-red-50 dark:bg-red-950/20 flex items-center justify-center shrink-0">
                        <span className="text-sm font-black text-red-600">{String(c.order_no).padStart(2, '0')}</span>
                      </div>
                      
                      <div className="flex-1">
                        <h3 className="font-bold text-lg dark:text-white">{c.title}</h3>
                        {c.is_draft && (
                          <span className="text-[8px] font-black uppercase text-gray-500 bg-gray-100 dark:bg-white/5 px-2 py-0.5 rounded-full mt-1 inline-block">
                            📝 Taslak
                          </span>
                        )}
                      </div>
                      
                      <div className="flex gap-2">
                        <button
                          onClick={() => moveChapter(idx, 'up')}
                          disabled={idx === 0}
                          className={`w-12 h-12 flex items-center justify-center rounded-xl font-black text-xl transition-all ${
                            idx === 0
                              ? 'bg-gray-100 dark:bg-white/5 text-gray-300 cursor-not-allowed'
                              : 'bg-blue-600 text-white hover:bg-blue-700 active:scale-95'
                          }`}
                        >
                          ↑
                        </button>
                        <button
                          onClick={() => moveChapter(idx, 'down')}
                          disabled={idx === visibleChapters.length - 1}
                          className={`w-12 h-12 flex items-center justify-center rounded-xl font-black text-xl transition-all ${
                            idx === visibleChapters.length - 1
                              ? 'bg-gray-100 dark:bg-white/5 text-gray-300 cursor-not-allowed'
                              : 'bg-blue-600 text-white hover:bg-blue-700 active:scale-95'
                          }`}
                        >
                          ↓
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* NORMAL MOD */
                    <>
                      <Link 
                        href={`/kitap/${id}/bolum/${c.id}`} 
                        className={`flex items-center justify-between p-6 bg-white dark:bg-white/5 border dark:border-white/5 rounded-[2rem] transition-all duration-300 hover:border-red-600 hover:shadow-xl ${
                          c.is_draft ? 'opacity-60 border-dashed' : ''
                        }`}
                      >
                        <div className="flex items-center gap-6 flex-1">
                          <div className="w-12 h-12 rounded-full bg-red-50 dark:bg-red-950/20 flex items-center justify-center shrink-0">
                            <span className="text-sm font-black text-red-600">{String(c.order_no).padStart(2, '0')}</span>
                          </div>
                          <div className="flex-1">
                            <div className="flex items-center gap-3 mb-1">
                              <h3 className="font-bold text-lg dark:text-white group-hover:text-red-600 transition-colors">
                                {c.title}
                              </h3>
                              {c.is_draft && (
                                <span className="text-[8px] font-black uppercase text-gray-500 bg-gray-100 dark:bg-white/5 px-2 py-0.5 rounded-full">
                                  📝 Taslak
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest">
                              {isAudiobook ? '🎧' : '👁️'} {c.views || 0} {isAudiobook ? 'dinleme' : 'okuma'}
                              {isPictureBook && Number(c.image_count) > 0 && ` · 🖼️ ${c.image_count} görsel`}
                            </p>
                          </div>
                        </div>
                        <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest opacity-0 group-hover:opacity-100 transition-opacity">
                          {isAudiobook ? 'DİNLE' : 'OKU'} →
                        </span>
                      </Link>
                      
                      {canEdit && (
                        <div className="flex gap-2 mt-2 ml-20 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button
                            onClick={() => handleToggleChapterDraft(c.id)}
                            className={`text-[9px] font-black uppercase transition-colors px-3 py-1 rounded-full ${
                              c.is_draft
                                ? 'text-blue-600 hover:text-blue-700 bg-blue-50 dark:bg-blue-950/20'
                                : 'text-gray-600 hover:text-gray-700 bg-gray-100 dark:bg-white/5'
                            }`}
                          >
                            {c.is_draft ? '🌍 Yayınla' : '📝 Taslağa Al'}
                          </button>
                          <Link 
                            href={isAudiobook
                              ? `/kitap/${id}/ses-bolumu-duzenle/${c.id}`
                              : isPictureBook
                                ? `/kitap/${id}/resim-bolumu-duzenle/${c.id}`
                                : `/kitap/${id}/bolum-duzenle/${c.id}`}
                            className="text-[9px] font-black uppercase text-blue-600 hover:text-blue-700 transition-colors px-3 py-1 bg-blue-50 dark:bg-blue-950/20 rounded-full"
                          >
                            ✏️ Düzenle
                          </Link>
                          <button
                            onClick={() => handleDeleteChapter(c.id)}
                            className="text-[9px] font-black uppercase text-red-600 hover:text-red-700 transition-colors px-3 py-1 bg-red-50 dark:bg-red-950/20 rounded-full"
                          >
                            🗑️ Sil
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* YORUMLAR */}
        <div className="pt-20 border-t dark:border-white/5">
           <h2 className="text-3xl font-black dark:text-white uppercase tracking-tighter italic mb-10 flex items-center gap-3">
             💬 Eser Hakkında Yorumlar
             <span className="text-sm text-gray-400 font-normal">({data.stats.comments})</span>
           </h2>
           <YorumAlani type="book" targetId={id} bookId={id} />
        </div>
      </div>
    </div>
  );
}
