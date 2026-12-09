'use client';

import { memo, useEffect, useRef, useState, use } from 'react';
import { supabase } from '@/lib/supabase';
import { pushBackHandler } from '@/lib/backHandler';
import Link from 'next/link';
import YorumAlani from '@/components/YorumAlani';
import { toast } from 'react-hot-toast';
import { createChapterVoteNotification } from '@/lib/notifications';
import Username from '@/components/Username';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import { splitChapterParagraphs } from '@/lib/chapterContent';
import PodcastAudioPlayer from '@/components/PodcastAudioPlayer';

function hasSearchParamValue(value) {
  return value !== null && value !== undefined && value !== '' && value !== 'null' && value !== 'undefined';
}

const imageLoadQueue = [];
let imageLoadInProgress = false;

function runNextImageLoad() {
  if (imageLoadInProgress) return;

  const nextItem = imageLoadQueue.shift();
  if (!nextItem) return;
  if (nextItem.cancelled || !nextItem.image.isConnected) {
    runNextImageLoad();
    return;
  }

  imageLoadInProgress = true;
  const { image } = nextItem;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    image.removeEventListener('load', finish);
    image.removeEventListener('error', finish);
    image.dataset.imageLoaded = 'true';
    imageLoadInProgress = false;
    runNextImageLoad();
  };
  nextItem.finish = finish;

  image.addEventListener('load', finish);
  image.addEventListener('error', finish);
  image.loading = 'eager';
  image.src = image.dataset.deferredSrc;
}

function queueImageLoad(image) {
  if (!image?.dataset.deferredSrc || image.dataset.imageQueued === 'true') {
    return () => {};
  }

  image.dataset.imageQueued = 'true';
  const item = { image, cancelled: false };
  imageLoadQueue.push(item);
  runNextImageLoad();

  return () => {
    item.cancelled = true;
    item.finish?.();
  };
}

function deferChapterImageSources(html) {
  return html.replace(
    /<img\b([^>]*?)\bsrc=(["'])(.*?)\2([^>]*)>/gi,
    '<img$1data-deferred-src=$2$3$2$4>'
  );
}

const ChapterParagraphContent = memo(function ChapterParagraphContent({ html }) {
  const contentRef = useRef(null);

  useEffect(() => {
    const images = Array.from(
      contentRef.current?.querySelectorAll('img[data-deferred-src]') || []
    );
    const cancelLoads = [];

    if (!('IntersectionObserver' in window)) {
      images.forEach(image => cancelLoads.push(queueImageLoad(image)));
      return () => cancelLoads.forEach(cancel => cancel());
    }

    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        cancelLoads.push(queueImageLoad(entry.target));
      });
    }, { rootMargin: '600px 0px' });

    images.forEach(image => observer.observe(image));
    return () => {
      observer.disconnect();
      cancelLoads.forEach(cancel => cancel());
    };
  }, [html]);

  return (
    <div
      ref={contentRef}
      className="chapter-reader-content"
      dangerouslySetInnerHTML={{ __html: deferChapterImageSources(html) }}
    />
  );
});

// Okuma konumu: bölüm bazında, uygulama/sekme açık kaldıkça (sessionStorage).
// Piksel yerine "ekranın üstündeki paragraf + o paragrafın ekrandaki yeri"
// saklanır; görseller sonradan yüklense de konum doğru kalır.
const READER_TOP_OFFSET = 140; // sabit üst menülerin kapladığı alan
const READ_POSITION_PARAMS = ['openPara', 'openParaKey', 'scrollTo', 'commentId'];

function readPositionStorageKey(chapterId) {
  return `kitaplab_read_pos_${chapterId}`;
}

function findParagraphElement(paraKey) {
  if (paraKey === null || paraKey === undefined) return null;
  const selectorValue = typeof CSS !== 'undefined' && CSS.escape
    ? CSS.escape(String(paraKey))
    : String(paraKey).replace(/"/g, '\\"');
  return document.querySelector(`[data-para-key="${selectorValue}"]`);
}

export default function BolumDetay({ params }) {
  const decodedParams = use(params);
  const id = decodedParams.id;
  const bolumId = decodedParams.bolumId;

  const [data, setData] = useState({ book: null, chapter: null, allChapters: [] });
  const [loading, setLoading] = useState(true);
  const [activePara, setActivePara] = useState(null);
  const [paraCommentCounts, setParaCommentCounts] = useState({});
  const [user, setUser] = useState(null);
  const [authorProfile, setAuthorProfile] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [coAuthorProfile, setCoAuthorProfile] = useState(null);
  const [coAuthorIsAdmin, setCoAuthorIsAdmin] = useState(false);

  const [likes, setLikes] = useState(0);
  const [hasLiked, setHasLiked] = useState(false);
  const [notFound, setNotFound] = useState(false);

  const [readerSettings, setReaderSettings] = useState({
    fontSize: 20,
    fontFamily: 'font-serif',
    theme: 'bg-[#fdfdfd] text-gray-800'
  });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isChapterListOpen, setIsChapterListOpen] = useState(false);
  const currentChapterRef = useRef(null);

  const searchParams = useSearchParams();

  useEffect(() => {
    window.scrollTo(0, 0);

    const saved = localStorage.getItem('yazio_reader_settings');
    if (saved) {
      setReaderSettings(JSON.parse(saved));
    } else {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      setReaderSettings(prev => ({
        ...prev,
        theme: prefersDark ? 'bg-[#0a0a0a] text-gray-400' : 'bg-[#fdfdfd] text-gray-800'
      }));
    }

    async function getFullData() {
      if (!bolumId || !id) return;
      try {
        const { data: chapter, error: chapterError } = await supabase.from('chapters').select('*').eq('id', bolumId).single();

        if (chapterError || !chapter) {
          setNotFound(true);
          setLoading(false);
          return;
        }
        
        const { data: book } = await supabase.from('books').select('*, co_author:profiles!co_author_id(username, email, role, avatar_url)').eq('id', id).single();
        const { data: all } = await supabase.from('chapters').select('id, title, is_draft').eq('book_id', id).order('order_no', { ascending: true });

        const { data: { user: currentUser } } = await supabase.auth.getUser();
        setUser(currentUser);

        const isAuthor = currentUser && book?.user_email === currentUser.email;
        
        let isUserAdmin = false;
        if (currentUser) {
          const { data: adminCheck } = await supabase
            .from('announcement_admins')
            .select('user_email')
            .eq('user_email', currentUser.email)
            .maybeSingle();
          isUserAdmin = !!adminCheck;
        }

        if (chapter?.is_draft && !isAuthor && !isUserAdmin) {
          window.location.href = '/';
          return;
        }

        if (book?.is_draft && !isAuthor && !isUserAdmin) {
          window.location.href = '/';
          return;
        }

        if (book?.user_email) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('username, avatar_url, email,role')
            .eq('email', book.user_email)
            .single();

          setAuthorProfile(profile);

          const { data: adminData } = await supabase
            .from('announcement_admins')
            .select('user_email')
            .eq('user_email', book.user_email)
            .maybeSingle();

          setIsAdmin(!!adminData);
        }

        if (book?.co_author_id && book?.co_author_status === 'accepted' && book?.co_author) {
          setCoAuthorProfile(book.co_author);

          const { data: coAdminData } = await supabase
            .from('announcement_admins')
            .select('user_email')
            .eq('user_email', book.co_author.email)
            .maybeSingle();

          setCoAuthorIsAdmin(!!coAdminData);
        }

        if (currentUser) {
          const viewKey = `viewed_chapter_${bolumId}_${currentUser.id}`;
          const hasViewed = localStorage.getItem(viewKey);

        if (!hasViewed) {
            localStorage.setItem(viewKey, 'true');

            await supabase.rpc('increment_view_count', {
              p_chapter_id: Number(bolumId),
              p_user_id: currentUser.id
            });
          }
          const { error: historyError } = await supabase.from('reading_history').upsert({
            user_email: currentUser.email,
            user_id: currentUser.id,
            book_id: Number(id),
            chapter_id: Number(bolumId),
            updated_at: new Date()
          }, { onConflict: 'user_email, book_id' });

          const { data: vote } = await supabase
            .from('chapter_votes')
            .select('*')
            .eq('chapter_id', bolumId)
            .eq('user_email', currentUser.email)
            .maybeSingle();

          setHasLiked(!!vote);
        }

        const { count: likeCount } = await supabase
          .from('chapter_votes')
          .select('*', { count: 'exact', head: true })
          .eq('chapter_id', bolumId);

        setLikes(likeCount || 0);

        const { data: counts } = await supabase
          .from('comments')
          .select('paragraph_id, paragraph_key')
          .eq('chapter_id', bolumId)
          .not('paragraph_id', 'is', null);
        const countMap = {};
        counts?.forEach(c => {
          if (c.paragraph_id !== null) {
            const paragraphTarget = c.paragraph_key || `${c.paragraph_id}`;
            countMap[paragraphTarget] = (countMap[paragraphTarget] || 0) + 1;
          }
        });

        setData({ book, chapter, allChapters: all || [] });
        setParaCommentCounts(countMap);
      } catch (err) {
        console.error("Yükleme hatası:", err);
      } finally {
        setLoading(false);
      }
    }
    getFullData();
  }, [id, bolumId]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (
        e.key === 'F12' ||
        (e.ctrlKey && e.shiftKey && (e.key === 'I' || e.key === 'J' || e.key === 'C')) ||
        (e.ctrlKey && (e.key === 'u' || e.key === 'U')) ||
        (e.ctrlKey && (e.key === 'c' || e.key === 'C')) ||
        (e.ctrlKey && (e.key === 'a' || e.key === 'A'))
      ) {
        e.preventDefault();
        e.stopPropagation();
        return false;
      }
    };

    const handleContextMenu = (e) => {
      e.preventDefault();
      return false;
    };

    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('contextmenu', handleContextMenu);
    
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('contextmenu', handleContextMenu);
    };
  }, []);

  useEffect(() => {
    if (loading || !data.chapter) return;

    const openPara = searchParams.get('openPara');
    const openParaKey = searchParams.get('openParaKey');
    const scrollTo = searchParams.get('scrollTo');
    const commentId = searchParams.get('commentId');
    const currentParagraphKeys = Array.isArray(data.chapter?.paragraph_keys)
      ? data.chapter.paragraph_keys
      : [];
    const paragraphTarget = hasSearchParamValue(openParaKey)
      ? openParaKey
      : hasSearchParamValue(openPara)
        ? (currentParagraphKeys[Number(openPara)] || openPara)
        : null;

    const timer = setTimeout(() => {
      if (hasSearchParamValue(paragraphTarget)) {
        setActivePara(paragraphTarget);
        
        setTimeout(() => {
          const paraElement = document.querySelector(`[data-para-key="${paragraphTarget}"]`);
          if (paraElement) {
            paraElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, 100);
        
        if (commentId) {
          let attempts = 0;
          const checkInterval = setInterval(() => {
            attempts++;
            const commentElement = document.querySelector(`[data-comment-id="${commentId}"]`);
            
            if (commentElement) {
              clearInterval(checkInterval);
              
              const scrollContainer = commentElement.closest('.overflow-y-auto');
              if (scrollContainer) {
                const elementTop = commentElement.offsetTop;
                scrollContainer.scrollTo({
                  top: elementTop - 100,
                  behavior: 'smooth'
                });
              }
              commentElement.classList.add('highlight-comment');
              setTimeout(() => {
                commentElement.classList.remove('highlight-comment');
              }, 3000);
            } else if (attempts >= 15) {
              clearInterval(checkInterval);
            }
          }, 400);
        }
      } else if (
        scrollTo === 'chapter-comments'
        || ((openPara !== null || openParaKey !== null) && commentId)
      ) {
        const commentsSection = document.getElementById('chapter-comments-section');
        if (commentsSection) {
          commentsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        
        if (commentId) {
          let attempts = 0;
          const checkInterval = setInterval(() => {
            attempts++;
            const commentElement = document.querySelector(`[data-comment-id="${commentId}"]`);

            if (commentElement) {
              clearInterval(checkInterval);
              commentElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
              commentElement.classList.add('highlight-comment');
              setTimeout(() => {
                commentElement.classList.remove('highlight-comment');
              }, 3000);
            } else if (attempts >= 15) {
              clearInterval(checkInterval);
            }
          }, 400);
        }
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [loading, data.chapter, searchParams]);

  useEffect(() => {
    if (!isChapterListOpen) return;

    const handleEscape = (event) => {
      if (event.key === 'Escape') setIsChapterListOpen(false);
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleEscape);

    const scrollTimer = window.setTimeout(() => {
      currentChapterRef.current?.scrollIntoView({ block: 'center' });
    }, 100);

    return () => {
      window.clearTimeout(scrollTimer);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isChapterListOpen]);

  const isChapterReady =
    !loading && Boolean(data.chapter) && String(data.chapter.id) === String(bolumId);

  // Geri dönüldüğünde / sayfa yenilendiğinde kaldığın paragrafa dön.
  const restoredChapterRef = useRef(null);
  useEffect(() => {
    if (!isChapterReady) return;
    if (restoredChapterRef.current === bolumId) return;
    restoredChapterRef.current = bolumId;

    // Bildirimden / yorum linkinden gelindiyse o hedef öncelikli.
    if (READ_POSITION_PARAMS.some(param => searchParams.get(param) !== null)) return;

    let saved = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(readPositionStorageKey(bolumId)) || 'null');
    } catch {
      saved = null;
    }
    if (!saved) return;

    let cancelled = false;
    let userMoved = false;
    const markUserMoved = () => { userMoved = true; };

    const applyPosition = () => {
      if (cancelled || userMoved) return;
      const paragraph = findParagraphElement(saved.key);
      const target = paragraph
        ? paragraph.getBoundingClientRect().top + window.scrollY - (Number(saved.offset) || 0)
        : Number(saved.y) || 0;
      if (target > 0) window.scrollTo(0, target);
    };

    const frame = window.requestAnimationFrame(applyPosition);
    // Üstteki görseller geç yüklenip içeriği kaydırırsa konumu bir kez daha düzelt.
    const retryTimers = [400, 1200].map(delay => window.setTimeout(applyPosition, delay));

    window.addEventListener('touchstart', markUserMoved, { passive: true });
    window.addEventListener('wheel', markUserMoved, { passive: true });
    window.addEventListener('keydown', markUserMoved);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      retryTimers.forEach(timer => window.clearTimeout(timer));
      window.removeEventListener('touchstart', markUserMoved);
      window.removeEventListener('wheel', markUserMoved);
      window.removeEventListener('keydown', markUserMoved);
    };
  }, [isChapterReady, bolumId, searchParams]);

  // Okurken konumu kaydet.
  useEffect(() => {
    if (!isChapterReady) return;

    const storageKey = readPositionStorageKey(bolumId);
    let frame = null;

    const savePosition = () => {
      frame = null;
      const paragraphs = document.querySelectorAll('[data-para-key]');
      let position = { key: null, offset: 0, y: window.scrollY };

      for (const paragraph of paragraphs) {
        const rect = paragraph.getBoundingClientRect();
        if (rect.bottom > READER_TOP_OFFSET) {
          position = { key: paragraph.dataset.paraKey, offset: rect.top, y: window.scrollY };
          break;
        }
      }

      try {
        sessionStorage.setItem(storageKey, JSON.stringify(position));
      } catch {
        // Depolama kapalıysa (gizli sekme vb.) sessizce geç.
      }
    };

    const onScroll = () => {
      if (frame === null) frame = window.requestAnimationFrame(savePosition);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [isChapterReady, bolumId]);

  // Android geri tuşu: yorum paneli / ayarlar / bölüm listesi açıksa önce onu kapat.
  const hasOpenOverlay = activePara !== null || isSettingsOpen || isChapterListOpen;
  useEffect(() => {
    if (!hasOpenOverlay) return;
    return pushBackHandler(() => {
      setActivePara(null);
      setIsSettingsOpen(false);
      setIsChapterListOpen(false);
    });
  }, [hasOpenOverlay]);

  const handleLike = async () => {
    if (!user) return toast.error("Beğenmek için giriş yapmalısın.");
    if (!user.email_confirmed_at) {
       return toast.error("Oy vermek için lütfen email adresinizi onaylayın.");
    }

    if (hasLiked) {
      const { error } = await supabase
        .from('chapter_votes')
        .delete()
        .eq('chapter_id', bolumId)
        .eq('user_email', user.email);

      if (!error) {
        setLikes(prev => prev - 1);
        setHasLiked(false);
      }
    } else {
      const { error } = await supabase
        .from('chapter_votes')
        .insert({
          chapter_id: bolumId,
          user_email: user.email
        });

      if (!error) {
        setLikes(prev => prev + 1);
        setHasLiked(true);

        await createChapterVoteNotification(bolumId);

      }
    }
  };

  const handleCommentAdded = (pId) => {
    if (pId !== null) {
      setParaCommentCounts(prev => ({ ...prev, [pId]: (prev[pId] || 0) + 1 }));
    }
  };

  const updateSettings = (newSettings) => {
    const updated = { ...readerSettings, ...newSettings };
    setReaderSettings(updated);
    localStorage.setItem('yazio_reader_settings', JSON.stringify(updated));
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center font-black opacity-10 animate-pulse text-5xl italic uppercase tracking-tighter">YUKLENIYOR</div>;

  if (notFound) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#fcfcfc] dark:bg-[#080808] px-6 text-center">
        <div className="text-8xl mb-6 animate-bounce select-none">
          👻
        </div>
        <h1 className="text-3xl md:text-5xl font-black text-gray-900 dark:text-white mb-4 tracking-tight">
          Bölüm Uçmuş!
        </h1>
        <p className="text-gray-500 dark:text-gray-400 mb-10 max-w-md text-sm md:text-base font-medium">
          Aradığın bu bölüm yazar tarafından silinmiş veya yayından kaldırılmış olabilir.
        </p>
        
        <div className="flex gap-4">
           <Link 
             href={`/kitap/${id}`} 
             className="bg-red-600 hover:bg-red-700 text-white font-bold py-4 px-8 rounded-2xl transition-all shadow-xl shadow-red-600/20 text-xs uppercase tracking-widest"
           >
             Kitaba Dön
           </Link>
           
           <Link 
             href="/"
             className="bg-gray-100 dark:bg-white/5 hover:bg-gray-200 dark:hover:bg-white/10 text-gray-900 dark:text-white font-bold py-4 px-8 rounded-2xl transition-all text-xs uppercase tracking-widest"
           >
             Ana Sayfa
           </Link>
        </div>
      </div>
    );
  }

  const isAuthor = user && data.book?.user_email === user.email;
  const visibleChapters = (isAuthor || isAdmin) 
    ? data.allChapters 
    : data.allChapters.filter(c => !c.is_draft);
  
  const visibleIndex = visibleChapters.findIndex(c => Number(c.id) === Number(bolumId));
  const prevChapter = visibleIndex > 0 ? visibleChapters[visibleIndex - 1] : null;
  const nextChapter = (visibleIndex !== -1 && visibleIndex < visibleChapters.length - 1) ? visibleChapters[visibleIndex + 1] : null;

  const paragraphs = splitChapterParagraphs(data.chapter?.content || '');
  const paragraphKeys = Array.isArray(data.chapter?.paragraph_keys)
    ? data.chapter.paragraph_keys
    : [];

  const authorLink = user && authorProfile?.email === user.email
    ? '/profil'
    : `/yazar/${authorProfile?.username || data.book?.username}`;
  const isAudiobook = data.book?.book_type === 'audio';
  const isPictureBook = data.book?.book_type === 'image';

  return (
    <div className="min-h-screen bg-[#fcfcfc] dark:bg-[#080808]">

      <nav className="fixed top-20 left-1/2 -translate-x-1/2 z-40 w-[88%] max-w-2xl h-12 bg-white/75 dark:bg-black/70 backdrop-blur-3xl border border-black/5 dark:border-white/10 rounded-full grid grid-cols-3 items-center px-4 md:px-6 shadow-lg shadow-black/5">
        <Link href={`/kitap/${id}`} className="justify-self-start text-[10px] font-black uppercase tracking-widest text-gray-400 hover:text-red-600 transition-all">
          ← Geri
        </Link>
        <button
          type="button"
          onClick={() => {
            setIsSettingsOpen(false);
            setIsChapterListOpen(true);
          }}
          className="justify-self-center flex items-center gap-2 rounded-full px-3 py-2 text-[10px] font-black uppercase tracking-widest text-gray-600 dark:text-gray-300 hover:bg-red-600/10 hover:text-red-600 transition-all"
          aria-haspopup="dialog"
          aria-expanded={isChapterListOpen}
        >
          <span aria-hidden="true" className="grid gap-[2px]">
            <span className="block h-[2px] w-3 rounded-full bg-current" />
            <span className="block h-[2px] w-3 rounded-full bg-current" />
            <span className="block h-[2px] w-3 rounded-full bg-current" />
          </span>
          Bölümler
        </button>
        {!isAudiobook && !isPictureBook && (
          <button
            onClick={() => {
              setIsChapterListOpen(false);
              setIsSettingsOpen(!isSettingsOpen);
            }}
            className="justify-self-end text-[10px] font-black uppercase tracking-widest text-gray-400 hover:text-red-600"
          >
            AYARLAR
          </button>
        )}
      </nav>

      {isChapterListOpen && (
        <div
          className="fixed inset-0 z-[300] flex items-center justify-center md:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="chapter-list-title"
        >
          <button
            type="button"
            aria-label="Bölüm listesini kapat"
            onClick={() => setIsChapterListOpen(false)}
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px] animate-in fade-in duration-200"
          />

          <div className="fixed left-1/2 -translate-x-1/2 top-[calc(1rem_+_env(safe-area-inset-top))] bottom-[calc(1rem_+_env(safe-area-inset-bottom))] w-[calc(100vw_-_2rem)] md:relative md:inset-auto md:translate-x-0 md:w-full md:max-w-lg md:max-h-[82vh] rounded-[1.6rem] md:rounded-[2rem] bg-[#fcfcfc] dark:bg-[#101010] border border-black/5 dark:border-white/10 shadow-2xl overflow-hidden flex flex-col animate-in slide-in-from-bottom-8 md:zoom-in-95 duration-300">
            <div className="md:hidden mx-auto mt-2 h-1 w-8 rounded-full bg-gray-300 dark:bg-white/20" />

            <div className="shrink-0 px-4 pt-2.5 pb-2.5 md:p-7 border-b border-black/5 dark:border-white/10">
              <div className="flex items-start justify-between gap-5">
                <div className="min-w-0">
                  <p className="mb-0.5 text-[8px] md:text-[9px] font-black uppercase tracking-[0.24em] text-red-600">
                    {visibleChapters.length} Bölüm
                  </p>
                  <h2 id="chapter-list-title" className="truncate text-base md:text-2xl font-black tracking-tight text-gray-950 dark:text-white">
                    {data.book?.title}
                  </h2>
                  <p className="mt-0.5 hidden md:block truncate text-xs font-medium text-gray-400">
                    Bir bölüm seç ve okumaya devam et
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsChapterListOpen(false)}
                  className="shrink-0 grid place-items-center w-8 h-8 md:w-10 md:h-10 rounded-full bg-black/5 dark:bg-white/10 text-sm text-gray-500 dark:text-gray-300 hover:bg-red-600 hover:text-white transition-all"
                  aria-label="Kapat"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-2 py-2 md:px-4 md:py-4 [scrollbar-width:thin] [scrollbar-color:rgba(220,38,38,.55)_transparent]">
              <div className="space-y-1 md:space-y-2">
                {visibleChapters.map((chapter, index) => {
                  const isCurrent = Number(chapter.id) === Number(bolumId);

                  return (
                    <Link
                      key={chapter.id}
                      ref={isCurrent ? currentChapterRef : null}
                      href={`/kitap/${id}/bolum/${chapter.id}`}
                      onClick={() => setIsChapterListOpen(false)}
                      aria-current={isCurrent ? 'page' : undefined}
                      className={`group flex items-center gap-2.5 md:gap-4 rounded-xl md:rounded-2xl px-3 py-2 md:px-4 md:py-4 border transition-all ${isCurrent
                        ? 'border-red-600 bg-red-600 text-white shadow-lg shadow-red-600/20'
                        : 'border-transparent bg-black/[0.025] dark:bg-white/[0.035] hover:border-red-600/25 hover:bg-red-600/[0.07] text-gray-800 dark:text-gray-200'
                      }`}
                    >
                      <span className={`shrink-0 grid place-items-center w-8 h-8 md:w-10 md:h-10 rounded-lg md:rounded-xl text-[10px] md:text-xs font-black tabular-nums ${isCurrent
                        ? 'bg-white/20 text-white'
                        : 'bg-white dark:bg-white/10 text-gray-400 group-hover:text-red-600 shadow-sm'
                      }`}>
                        {String(index + 1).padStart(2, '0')}
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-[13px] md:text-sm font-bold">{chapter.title}</span>
                          {chapter.is_draft && (
                            <span className={`shrink-0 rounded-full px-2 py-1 text-[8px] font-black uppercase tracking-wider ${isCurrent ? 'bg-white/20' : 'bg-amber-500/10 text-amber-600'}`}>
                              Taslak
                            </span>
                          )}
                        </span>
                        <span className={`mt-0.5 block text-[8px] md:text-[9px] font-black uppercase tracking-[0.18em] ${isCurrent ? 'text-white/70' : 'text-gray-400'}`}>
                          {isCurrent ? 'Şu an okuyorsun' : `${index + 1}. bölüm`}
                        </span>
                      </span>

                      <span className={`shrink-0 text-lg transition-transform group-hover:translate-x-1 ${isCurrent ? 'text-white' : 'text-gray-300 dark:text-gray-600 group-hover:text-red-600'}`} aria-hidden="true">
                        →
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>

            <div className="shrink-0 px-4 py-2.5 md:px-6 md:py-4 border-t border-black/5 dark:border-white/10 bg-white/60 dark:bg-black/20 text-center">
              <p className="text-[9px] font-bold uppercase tracking-widest text-gray-400">
                {visibleIndex + 1}. bölümdesin · {visibleChapters.length - visibleIndex - 1} bölüm kaldı
              </p>
            </div>
          </div>
        </div>
      )}

      {!isAudiobook && !isPictureBook && isSettingsOpen && (
        <div className="fixed top-32 left-1/2 -translate-x-1/2 z-[60] w-[85%] max-w-md bg-white dark:bg-gray-900 border dark:border-white/10 rounded-[2.5rem] p-8 shadow-2xl animate-in zoom-in duration-200">
          <div className="flex justify-between items-center mb-8"><span className="text-[9px] font-black uppercase tracking-widest opacity-40">Okuma Ayarları</span><button onClick={() => setIsSettingsOpen(false)}>✕</button></div>
          <div className="space-y-8">
            <div>
              <div className="flex justify-between mb-4"><span className="text-[10px] font-bold uppercase tracking-widest">Boyut</span><span className="text-[10px] font-black">{readerSettings.fontSize}px</span></div>
              <input type="range" min="14" max="32" value={readerSettings.fontSize} onChange={(e) => updateSettings({ fontSize: Number(e.target.value) })} className="w-full h-1 bg-gray-100 dark:bg-white/10 rounded-lg appearance-none cursor-pointer accent-red-600" />
            </div>
            <div className="flex gap-4">
              <button onClick={() => updateSettings({ theme: 'bg-[#fdfdfd] text-gray-800' })} className="flex-1 h-10 rounded-xl bg-[#fdfdfd] border text-[9px] font-black uppercase">Light</button>
              <button onClick={() => updateSettings({ theme: 'bg-[#f4ecd8] text-[#5b4636]' })} className="flex-1 h-10 rounded-xl bg-[#f4ecd8] border text-[9px] font-black uppercase">Sepya</button>
              <button onClick={() => updateSettings({ theme: 'bg-[#0a0a0a] text-gray-400' })} className="flex-1 h-10 rounded-xl bg-[#0a0a0a] border text-[9px] font-black uppercase">Dark</button>
            </div>
          </div>
        </div>
      )}

      <div className="flex justify-center min-h-screen relative">
        <main className={`w-full max-w-2xl pt-48 pb-20 ${isPictureBook ? 'px-3 md:px-6' : 'px-6 md:px-8'} shrink-0 transition-colors duration-500 ${
          isAudiobook || isPictureBook ? 'bg-[#0b0b0b] text-white' : readerSettings.theme
        }`}>
          <header 
            className={`${isAudiobook || isPictureBook ? 'mb-10' : 'mb-24'} text-center select-none`}
            onCopy={(e) => e.preventDefault()}
            onContextMenu={(e) => e.preventDefault()}
          >
            <h1 className={`text-3xl md:text-5xl ${readerSettings.fontFamily} tracking-tight mb-4`}>{data.chapter?.title}</h1>
          </header>

          {isAudiobook ? (
            <PodcastAudioPlayer
              src={data.chapter?.audio_url}
              title={data.chapter?.title}
              bookTitle={data.book?.title}
              coverUrl={data.book?.cover_url}
              storageKey={`kitaplab_audio_progress_${bolumId}`}
            />
          ) : isPictureBook ? (
            <article
              className="select-none space-y-8"
              onCopy={(e) => e.preventDefault()}
              onContextMenu={(e) => e.preventDefault()}
            >
              {paragraphs.map((para, i) => {
                const paraId = i.toString();
                const paraKey = paragraphKeys[i] || paraId;
                const count = paraCommentCounts[paraKey] || 0;
                const isActive = activePara === paraKey;

                return (
                  <figure
                    key={paraKey}
                    className={`picture-book-page overflow-hidden rounded-3xl border transition-colors ${
                      isActive ? 'border-red-600' : 'border-white/10'
                    } bg-black`}
                    data-para-id={paraId}
                    data-para-key={paraKey}
                  >
                    <ChapterParagraphContent html={para} />
                    <figcaption className="flex items-center justify-between gap-3 px-4 py-3">
                      <span className="text-[10px] font-black uppercase tracking-widest text-white/35">
                        {i + 1} / {paragraphs.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActivePara(isActive ? null : paraKey)}
                        className={`flex items-center gap-2 rounded-full px-4 py-2 text-[10px] font-black uppercase tracking-widest transition-colors ${
                          isActive || count > 0
                            ? 'bg-red-600 text-white hover:bg-red-500'
                            : 'bg-white/10 text-white/70 hover:bg-white/20 hover:text-white'
                        }`}
                      >
                        <span aria-hidden="true">💬</span>
                        {count > 0 ? `${count} Yorum` : 'Yorum Yap'}
                      </button>
                    </figcaption>
                  </figure>
                );
              })}
            </article>
          ) : (
            <article
              className={`${readerSettings.fontFamily} leading-[2.1] select-none`}
              style={{ fontSize: `${readerSettings.fontSize}px` }}
              onCopy={(e) => e.preventDefault()}
              onContextMenu={(e) => e.preventDefault()}
            >
              {paragraphs.map((para, i) => {
                const paraId = i.toString();
                const paraKey = paragraphKeys[i] || paraId;
                const count = paraCommentCounts[paraKey] || 0;

                return (
                  <div
                    key={paraKey}
                    className="relative group mb-4 isolate"
                    data-para-id={paraId}
                    data-para-key={paraKey}
                  >
                    <div className="relative">
                      <div
                        className={`
                          transition-all duration-500
                          pr-0 md:pr-7
                          ${activePara === paraKey ? 'bg-black/5 dark:bg-white/5 rounded-2xl px-3 py-2 -ml-3' : ''}
                        `}
                      >
                        <ChapterParagraphContent html={para} />
                      </div>

                      <div
                        onClick={() => setActivePara(activePara === paraKey ? null : paraKey)}
                        className={`
                          absolute right-[-12px] top-1/2 -translate-y-1/2
                          w-[15px] h-[15px] md:w-[25px] md:h-[25px]
                          rounded-full bg-gray-400 opacity-40
                          z-10 cursor-pointer
                          transition-all
                          group-hover:w-4 group-hover:h-4
                          group-hover:bg-red-600 group-hover:opacity-100
                          ${count > 0 || activePara === paraKey ? 'w-4 h-4 bg-red-600 opacity-100' : ''}
                        `}
                      >
                        {(count > 0 || activePara === paraKey) && (
                          <span className="absolute inset-0 flex items-center justify-center text-[8px] text-white scale-[0.7]">
                            {count > 0 ? count : '+'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </article>
          )}

          <div className="mt-16 flex items-center justify-between gap-6 border-t border-current/10 pt-8">
            {prevChapter ? (
              <Link href={`/kitap/${id}/bolum/${prevChapter.id}`} className="flex-1 h-11 flex items-center justify-center rounded-full bg-current/5 text-[9px] font-black uppercase tracking-widest opacity-60 hover:opacity-100 hover:bg-current/10 transition-all">
                ← Önceki
              </Link>
            ) : <div className="flex-1" />}

            {nextChapter ? (
              <Link href={`/kitap/${id}/bolum/${nextChapter.id}`} className="flex-1 h-11 flex items-center justify-center rounded-full bg-red-600 text-white text-[9px] font-black uppercase tracking-widest shadow-xl hover:bg-red-700 transition-all">
                Sonraki →
              </Link>
            ) : (
              <div className="flex-1 h-11 flex items-center justify-center rounded-full border border-current/10 text-[9px] font-black uppercase opacity-20 text-center">
                Eserin Sonu
              </div>
            )}
          </div>

       {authorProfile && (
            <div className="mt-8 flex items-center justify-between gap-4 p-5 rounded-2xl bg-current/5 transition-all border border-current/10">
              <div className="flex items-center gap-3 md:gap-4 flex-1 min-w-0">
                <Link href={authorLink} className="flex items-center gap-3 md:gap-4 min-w-0 group/author">
                  <div className={`w-12 h-12 rounded-full overflow-hidden shrink-0 border-2 border-transparent group-hover/author:border-red-600 transition-all ${readerSettings.theme.includes('bg-[#f4ecd8]')
                    ? 'bg-[#e8d9c3]'
                    : readerSettings.theme.includes('bg-[#0a0a0a]')
                      ? 'bg-white/10'
                      : 'bg-gray-200'
                    }`}>
                    {authorProfile.avatar_url ? (
                      <img src={authorProfile.avatar_url} className="w-full h-full object-cover" alt="" />
                    ) : (
                      <div className={`w-full h-full flex items-center justify-center font-black text-lg ${readerSettings.theme.includes('bg-[#f4ecd8]')
                        ? 'text-[#8b7355]'
                        : readerSettings.theme.includes('bg-[#0a0a0a]')
                          ? 'text-gray-400'
                          : 'text-gray-600'
                        }`}>
                        {authorProfile.username?.[0]?.toUpperCase() || 'Y'}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col shrink min-w-0">
                    <p className={`text-[10px] font-black uppercase tracking-widest mb-1 ${readerSettings.theme.includes('bg-[#f4ecd8]')
                      ? 'text-[#8b7355] opacity-60'
                      : readerSettings.theme.includes('bg-[#0a0a0a]')
                        ? 'text-gray-500'
                        : 'text-gray-400'
                      }`}>
                      {coAuthorProfile ? 'YAZARLAR' : 'YAZAR'}
                    </p>
                    <div className="text-sm font-bold group-hover/author:text-red-600 transition-colors flex items-center gap-x-1.5">
                      <Username
                        username={authorProfile.username || data.book?.username}
                        isAdmin={isAdmin}
                        isPremium={authorProfile?.role === 'premium'}
                      />
                    </div>
                  </div>
                </Link>

                {coAuthorProfile && (
                  <span className="text-[12px] opacity-40 font-black">&</span>
                )}

                {coAuthorProfile && (
                  <Link 
                    href={`/yazar/${coAuthorProfile.username}`} 
                    className="flex items-center gap-3 md:gap-4 min-w-0 group/coauthor"
                  >
                    <div className="text-sm font-bold group-hover/coauthor:text-red-600 transition-colors">
                      <Username
                        username={coAuthorProfile.username}
                        isAdmin={coAuthorIsAdmin}
                        isPremium={coAuthorProfile.role === 'premium'}
                      />
                    </div>

                    <div className={`w-12 h-12 rounded-full overflow-hidden shrink-0 border-2 border-transparent group-hover/coauthor:border-red-600 animate-in fade-in slide-in-from-right-2 duration-500 transition-all ${readerSettings.theme.includes('bg-[#f4ecd8]')
                      ? 'bg-[#e8d9c3]'
                      : readerSettings.theme.includes('bg-[#0a0a0a]')
                        ? 'bg-white/10'
                        : 'bg-gray-200'
                      }`}>
                      {coAuthorProfile.avatar_url ? (
                        <img src={coAuthorProfile.avatar_url} className="w-full h-full object-cover" alt="" />
                      ) : (
                        <div className={`w-full h-full flex items-center justify-center font-black text-lg ${readerSettings.theme.includes('bg-[#f4ecd8]')
                          ? 'text-[#8b7355]'
                          : readerSettings.theme.includes('bg-[#0a0a0a]')
                            ? 'text-gray-400'
                            : 'text-gray-600'
                          }`}>
                          {coAuthorProfile.username?.[0]?.toUpperCase() || 'O'}
                        </div>
                      )}
                    </div>
                  </Link>
                )}
              </div>
              <div className="text-red-600 opacity-20 shrink-0 ml-1">→</div>
            </div>
          )}
        </main>

        {!isAudiobook && (
        <aside className={`keyboard-safe-overlay fixed inset-0 md:inset-auto md:top-24 md:right-8 md:bottom-8 md:w-[400px] transition-all duration-500 z-[60] ${activePara !== null ? 'opacity-100 translate-x-0' : 'opacity-0 translate-x-full md:translate-x-12 pointer-events-none'
          }`}>
          <div
            className="absolute inset-0 bg-black/50 md:hidden"
            onClick={() => setActivePara(null)}
          />

          <div className="keyboard-safe-panel absolute left-4 right-4 top-16 bottom-4 md:inset-0 bg-white dark:bg-[#0f0f0f] md:border dark:border-white/10 rounded-[2rem] shadow-2xl flex flex-col overflow-hidden">
            
            <div className="shrink-0 p-4 border-b dark:border-white/5 flex justify-between items-center font-black text-[8px] uppercase tracking-widest bg-white dark:bg-[#0f0f0f] z-50 relative rounded-t-[2rem]">
              <span className="opacity-40">{isPictureBook ? 'Görsel Yorumları' : 'Paragraf Yorumları'}</span>
              
              <button 
                onClick={() => setActivePara(null)} 
                className="text-black dark:text-white hover:text-red-600 text-xl font-bold p-4 -mr-4 flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-hidden relative bg-gray-50 dark:bg-black/20">
              <YorumAlani
                key={`paragraph-${activePara}`}
                type="paragraph"
                targetId={bolumId}
                bookId={id}
                paraId={
                  paragraphKeys.indexOf(activePara) >= 0
                    ? paragraphKeys.indexOf(activePara)
                    : Number(activePara)
                }
                paraKey={paragraphKeys.includes(activePara) ? activePara : null}
                onCommentAdded={handleCommentAdded}
                onStatsUpdate={(newStats) => {
                  console.log('Kitap stats güncellendi (paragraf):', newStats);
                }}
              />
            </div>
          </div>
        </aside>
        )}
      </div>

      <section id="chapter-comments-section" className="bg-[#fcfcfc] dark:bg-[#080808] pt-12 pb-20">
        <div className="max-w-2xl mx-auto px-6 md:px-8">
          <div className="p-8 border-4 border-red-600 rounded-3xl bg-white/50 dark:bg-black/30">
            <div className="text-center mb-12">
              <h2 className="text-3xl md:text-4xl font-black flex items-center justify-center gap-3 dark:text-white">
                <span className="text-red-600">📖</span>
                Bölüm Yorumları
              </h2>

              <div className="flex justify-center gap-3 mt-6 flex-wrap">
                <button
                  onClick={handleLike}
                  className={`flex items-center gap-3 px-8 py-3 rounded-full text-xs font-black uppercase tracking-widest transition-all shadow-xl hover:scale-105 active:scale-95 ${hasLiked
                    ? 'bg-red-600 text-white shadow-red-600/30'
                    : 'bg-white dark:bg-white/10 text-gray-500 dark:text-gray-400 hover:text-red-600'
                    }`}
                >
                  <span className="text-xl">{hasLiked ? '❤️' : '🤍'}</span>
                  <span>{hasLiked ? 'Beğendin' : 'Bölümü Beğen'} • {likes}</span>
                </button>

                {user && (
                  <button
                    onClick={async () => {
                      const reason = prompt("Şikayet sebebiniz nedir?");
                      if (!reason) return;
                      
                      const { error } = await supabase.from('reports').insert({
                        reporter_id: user.id,
                        target_type: 'chapter',
                        target_id: bolumId,
                        reason: reason,
                        content_snapshot: `${data.book?.title} - ${data.chapter?.title}`
                      });
                      
                      if (!error) {
                        toast.success("Bölüm raporlandı.");
                      } else {
                        toast.error("Hata oluştu.");
                      }
                    }}
                    className="flex items-center gap-2 px-6 py-3 rounded-full text-xs font-black uppercase tracking-widest bg-gray-100 dark:bg-white/5 text-gray-500 hover:text-red-600 transition-all hover:scale-105"
                  >
                    <span>🚨</span>
                    <span>Rapor Et</span>
                  </button>
                )}
              </div>

              <p className="text-xs text-gray-500 dark:text-gray-400 mt-6 uppercase tracking-widest">
                Bu bölüm hakkında ne düşündünüz?
              </p>
            </div>

            {bolumId && id ? (
              <YorumAlani
                type="chapter"
                targetId={bolumId}
                bookId={id}
                paraId={null}
                onCommentAdded={handleCommentAdded}
                includeParagraphs={!isAudiobook}
                onStatsUpdate={(newStats) => {
                  console.log('Kitap stats güncellendi (bölüm):', newStats);
                }}
              />
            ) : (
              <p className="text-center text-red-500">ID&apos;ler yüklenemedi</p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
