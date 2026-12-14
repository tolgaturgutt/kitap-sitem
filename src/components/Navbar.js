'use client';

import NextLink from 'next/link';
import { supabase } from '@/lib/supabase';
import { useRouter, usePathname } from 'next/navigation';
import { useEffect, useState, useRef } from 'react';
import toast from 'react-hot-toast';
import { useTheme } from 'next-themes';
import Username from '@/components/Username';
import Image from 'next/image';
import BookCoverImage from '@/components/BookCoverImage';
import { getAdminEmails } from '@/lib/admins';
import NavIcon from '@/components/NavIcon';

function Link(props) {
  return <NextLink prefetch={false} {...props} />;
}

function hasParagraphTarget(value) {
  return (
    value !== null &&
    value !== undefined &&
    value !== '' &&
    value !== 'null' &&
    value !== 'undefined'
  );
}

async function fetchNotifications(email) {
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

  const { data: notifications } = await supabase
    .from('notifications')
    .select('*')
    .eq('recipient_email', email)
    .gte('created_at', sevenDaysAgo.toISOString())
    .order('created_at', { ascending: false });

  if (!notifications?.length) return [];

  const chapterIds = [...new Set(notifications.filter(item => item.chapter_id).map(item => item.chapter_id))];
  const panoIds = [...new Set(notifications.filter(item => item.pano_id).map(item => item.pano_id))];

  const [{ data: chapters }, { data: panos }] = await Promise.all([
    chapterIds.length
      ? supabase.from('chapters').select('id, title').in('id', chapterIds)
      : Promise.resolve({ data: [] }),
    panoIds.length
      ? supabase.from('panolar').select('id, title').in('id', panoIds)
      : Promise.resolve({ data: [] }),
  ]);

  const chapterTitles = new Map((chapters || []).map(chapter => [chapter.id, chapter.title]));
  const panoTitles = new Map((panos || []).map(pano => [pano.id, pano.title]));

  return notifications.map(notification => ({
    ...notification,
    chapter_title: chapterTitles.get(notification.chapter_id),
    pano_title: panoTitles.get(notification.pano_id),
  }));
}

export default function Navbar({ showLogoOnDesktop = true }) {
  const [user, setUser] = useState(null);
  const [mounted, setMounted] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();
  const router = useRouter();
  const pathname = usePathname();

  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState({ books: [], users: [] });
  const [showSearch, setShowSearch] = useState(false);

  const searchRef = useRef(null);
  const mobileSearchRef = useRef(null);

  const [notifications, setNotifications] = useState([]);
  const [isClearingNotifications, setIsClearingNotifications] = useState(false);
  const [invites, setInvites] = useState([]);
  const [showNotifs, setShowNotifs] = useState(false);
  const notifRef = useRef(null);
  const [userProfile, setUserProfile] = useState(null);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const profileMenuRef = useRef(null);
  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const [adminEmails, setAdminEmails] = useState([]);
  const [notifTab, setNotifTab] = useState('activity');
  const [showCreateMenu, setShowCreateMenu] = useState(false);
  const createMenuRef = useRef(null);

  const hideNavbar = pathname === '/sifre-yenile';

 useEffect(() => {
    const mountedTimer = window.setTimeout(() => setMounted(true), 0);
    const loadSession = async () => {
      // YENİ: Admin listesini çek (Giriş yapmasa bile herkes adminleri doğru görsün)
      const fetchAdmins = async () => {
        setAdminEmails(await getAdminEmails());
      };
      fetchAdmins();

      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        setUser(session.user);

        if (session.user.user_metadata?.avatar_url) {
          setUserProfile({
            avatar_url: session.user.user_metadata.avatar_url,
            username: session.user.user_metadata.username || session.user.email.split('@')[0]
          });
        }

        const fetchProfile = async () => {
          const { data: profile } = await supabase
            .from('profiles')
            .select('avatar_url, username,role')
            .eq('id', session.user.id)
            .maybeSingle();

          if (profile) setUserProfile(profile);
        };

        const fetchNotifs = async () => {
          setNotifications(await fetchNotifications(session.user.email));
        };

        // --- YENİ: Ortak Yazar Davetlerini Çek ---
        const fetchInvites = async () => {
          const { data } = await supabase
            .from('books')
            .select('id, title, username')
            .eq('co_author_id', session.user.id)
            .eq('co_author_status', 'pending');
          
          if (data) setInvites(data);
        };

        fetchProfile();
        fetchNotifs();
        fetchInvites(); 
      }
    };
    loadSession();

    const handleClickOutside = (e) => {
      const isOutsideDesktop = searchRef.current && !searchRef.current.contains(e.target);
      const isOutsideMobile = mobileSearchRef.current && !mobileSearchRef.current.contains(e.target);

      if (isOutsideDesktop && isOutsideMobile) {
        setShowSearch(false);
      }

      if (notifRef.current && !notifRef.current.contains(e.target)) setShowNotifs(false);
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target)) setShowProfileMenu(false);
      if (createMenuRef.current && !createMenuRef.current.contains(e.target)) setShowCreateMenu(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.clearTimeout(mountedTimer);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

 useEffect(() => {
    let cancelled = false;

    const timer = setTimeout(async () => {
      if (query.trim().length > 1) {
        const searchTerm = query.trim();
        const [{ data: bookResults }, { data: userResults }] = await Promise.all([
          supabase
            .from('books')
            .select('id, title, cover_url, username, user_email, co_author_id, co_author_status, chapters!inner(id), profiles:user_id(username, email, role), co_author:profiles!co_author_id(username, email, role)')
            .ilike('title', `%${searchTerm}%`)
            .eq('is_draft', false)
            .eq('chapters.is_draft', false)
            .limit(5),
          supabase
            .from('profiles')
            .select('id, username, full_name, avatar_url, email, role')
            .or(`username.ilike.%${searchTerm}%,full_name.ilike.%${searchTerm}%`)
            .limit(5),
        ]);

        let b = bookResults;

        if (b) {
          b = b.filter(kitap => kitap.chapters && kitap.chapters.length > 0).slice(0, 5);
          
          // VERİYİ İŞLE (Adminleri ve Ortak Yazarları formatla)
          b = b.map(book => {
            const ownerEmail = book.profiles?.email || book.user_email;
            const hasAcceptedCoAuthor = book.co_author_id && book.co_author_status === 'accepted' && book.co_author;
            const coAuthorEmail = book.co_author?.email;

            return {
              ...book,
              username: book.profiles?.username || book.username,
              author_role: book.profiles?.role,
              is_admin: adminEmails.includes(ownerEmail), // Gerçek admin kontrolü
              co_author_name: hasAcceptedCoAuthor ? book.co_author.username : null,
              co_author_role: hasAcceptedCoAuthor ? book.co_author.role : null,
              co_author_is_admin: coAuthorEmail ? adminEmails.includes(coAuthorEmail) : false
            };
          });
        }

        // Kullanıcılara da gerçek admin kontrolü yap
        const mappedUsers = userResults?.map(user => ({
          ...user,
          is_admin: adminEmails.includes(user.email)
        })) || [];

        if (cancelled) return;

        setSearchResults({ books: b || [], users: mappedUsers });
        setShowSearch(true);
      } else setShowSearch(false);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, adminEmails]);
  async function handleLogout() {
    await supabase.auth.signOut();
    setUser(null);
    router.push('/');
    router.refresh();
  }

  async function toggleNotifications() {
    const newState = !showNotifs;
    setShowNotifs(newState);

    if (newState && user && notifications.some(n => !n.is_read)) {
      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('recipient_email', user.email)
        .eq('is_read', false);

      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
    }
  }
  // 🔥 REALTIME BİLDİRİM DİNLEYİCİSİ (Bunu eklemen yeterli)
  // 🔥 REALTIME BİLDİRİM DİNLEYİCİSİ (Çarpı Butonlu & Şık Tasarım)
  useEffect(() => {
    if (!user) return;

    // Kanalı oluşturuyoruz
    const channel = supabase
      .channel('bildirim-dinleyici')
      .on(
        'postgres_changes',
        {
          event: 'INSERT', // Yeni veri eklendiğinde
          schema: 'public',
          table: 'notifications',
          filter: `recipient_email=eq.${user.email}` // Sadece BANA gelenleri dinle
        },
        async (payload) => {
          console.log("🔔 Anlık bildirim geldi:", payload);

          // Listeyi yenile ki zil ikonundaki sayı artsın
          setNotifications(await fetchNotifications(user.email));

          // 👇 BURASI: Çarpı butonlu özel bildirim kutusu
          toast((t) => (
            <div className="flex items-center justify-between w-full gap-4 min-w-[250px]">
              <div className="flex items-center gap-2">
                <span className="text-xl">🔔</span>
                <span className="text-sm font-bold">Yeni bir bildiriminiz var!</span>
              </div>
              {/* ÇARPI BUTONU */}
              <button
                onClick={() => toast.dismiss(t.id)}
                className="w-6 h-6 flex items-center justify-center rounded-full hover:bg-white/20 transition-colors text-xs font-black border border-white/10"
              >
                ✕
              </button>
            </div>
          ), {
            id: `realtime-notification-${payload.new.id}`,
            // Kutunun dış görünüş ayarları (Karanlık tema)
            style: {
              background: '#1a1a1a', // Koyu gri arka plan
              color: '#fff',         // Beyaz yazı
              border: '1px solid rgba(255,255,255,0.1)',
              borderRadius: '12px',
              padding: '12px 16px',
            },
            duration: 5000, // 5 saniye sonra kendiliğinden gider
            position: 'bottom-right', // Sağ altta çıksın
          });
        }
      )
      .subscribe();

    // Temizlik: Sayfadan çıkınca dinlemeyi bırak
    return () => {
      supabase.removeChannel(channel);
    };
  }, [user]);

  function handleSearchTrigger() {
    if (!query.trim()) return;
    setShowSearch(false);
    setShowMobileSearch(false);
    router.push(`/arama?q=${encodeURIComponent(query)}`);
  }
  // 🗑️ BİLDİRİM SİLME FONKSİYONU
  async function deleteNotification(e, id) {
    e.preventDefault(); // Linke tıklamayı engelle
    e.stopPropagation();

    // Listeden hemen sil (Hız hissi için)
    setNotifications((prev) => prev.filter((n) => n.id !== id));

    const { error } = await supabase
      .from('notifications')
      .delete()
      .eq('id', id)
      .eq('recipient_email', user.email);

    if (error) {
      toast.error('Silinemedi');
      setNotifications(await fetchNotifications(user.email)); // Hata olursa geri yükle
    } else {
    }
  }

  async function clearNotifications() {
    if (!user || notifications.length === 0 || isClearingNotifications) return;

    setIsClearingNotifications(true);
    setNotifications([]);

    const { error } = await supabase
      .from('notifications')
      .delete()
      .eq('recipient_email', user.email);

    if (error) {
      toast.error('Bildirimler temizlenemedi');
      setNotifications(await fetchNotifications(user.email));
    } else {
    }

    setIsClearingNotifications(false);
  }

  if (!mounted || hideNavbar) return null;

  const socialNotifs = notifications.filter(n => n.type === 'follow' || (n.type === 'reply' && n.pano_id));
  const activityNotifs = notifications.filter(n =>
    n.type === 'vote' ||
    n.type === 'chapter_vote' ||
    n.type === 'comment' ||
    n.type === 'comment_like' ||
    n.type === 'new_chapter' ||
    n.type === 'library_add' ||
    n.type === 'pano_vote' ||
    n.type === 'pano_comment' ||
    n.type === 'pano_comment_like' ||
    n.type === 'quote_vote' ||
    n.type === 'quote_comment' ||
    n.type === 'quote_reply' ||
    n.type === 'quote_comment_like' ||
    n.type === 'announcement' ||
    n.type === 'streak_reward' ||
    (n.type === 'reply' && !n.pano_id)
  );
  const unreadCount = notifications.filter(n => !n.is_read).length;
  const totalAlerts = unreadCount + invites.length;
  // --- YENİ: Daveti Yanıtlama Fonksiyonu ---
  async function respondToInvite(bookId, accept) {
    // Kabul ederse accepted yap, reddederse co_author sütunlarını tamamen temizle
    const updateData = accept 
      ? { co_author_status: 'accepted' } 
      : { co_author_id: null, co_author_status: null };

    const { error } = await supabase
      .from('books')
      .update(updateData)
      .eq('id', bookId);

    if (error) {
      toast.error('İşlem başarısız oldu.');
    } else {
      toast.success(accept ? '✅ Ortaklık davetini kabul ettin!' : '❌ Daveti reddettin.');
      // Daveti listeden sil ki ekrandan kaybolsun
      setInvites(prev => prev.filter(inv => inv.id !== bookId));
    }
  }





  // Navbar.js içindeki getNotificationLink fonksiyonunu BU HALE getir:

  function getNotificationLink(n) {
    // 🔍 DEBUG: Bildirimi console'a yazdır
    console.log('📢 Bildirim verisi:', {
      type: n.type,
      paragraph_id: n.paragraph_id,
      paragraph_key: n.paragraph_key,
      paragraph_id_type: typeof n.paragraph_id,
      comment_id: n.comment_id,
      book_id: n.book_id,
      chapter_id: n.chapter_id
    });

    switch (n.type) {
      case 'vote':
        return n.book_id ? `/kitap/${n.book_id}` : '#';

      case 'chapter_vote':
        return n.book_id && n.chapter_id ? `/kitap/${n.book_id}/bolum/${n.chapter_id}` : '#';

      case 'comment':
      case 'comment_like':
        if (n.chapter_id && n.book_id) {
          // 🔥 PARAGRAF YORUMU MU KONTROL ET - null string de kontrol et
          if (hasParagraphTarget(n.paragraph_key)) {
            return `/kitap/${n.book_id}/bolum/${n.chapter_id}?openParaKey=${n.paragraph_key}&commentId=${n.comment_id || ''}`;
          } else if (hasParagraphTarget(n.paragraph_id)) {
            console.log('✅ Paragraf yorumuna gidiliyor:', n.paragraph_id);
            // Paragraf yorumu - paragrafa git ve aç
            return `/kitap/${n.book_id}/bolum/${n.chapter_id}?openPara=${n.paragraph_id}&commentId=${n.comment_id || ''}`;
          } else {
            console.log('✅ Bölüm yorumuna gidiliyor');
            // Bölüm yorumu - bölüm yorumlarına git
            return `/kitap/${n.book_id}/bolum/${n.chapter_id}?scrollTo=chapter-comments&commentId=${n.comment_id || ''}`;
          }
        } else if (n.book_id) {
          return `/kitap/${n.book_id}`;
        }
        return '#';

      case 'new_chapter':
        return n.book_id && n.chapter_id ? `/kitap/${n.book_id}/bolum/${n.chapter_id}` : '#';

      case 'library_add':
        return n.book_id ? `/kitap/${n.book_id}` : '#';

      case 'pano_vote':
      case 'pano_comment':
      case 'pano_comment_like':
        return n.pano_id ? `/pano/${n.pano_id}` : '#';

      case 'quote_vote':
      case 'quote_comment':
      case 'quote_reply':
      case 'quote_comment_like':
        return n.quote_id ? `/alintilar?quote=${n.quote_id}` : '/alintilar';

      case 'reply':
        if (n.pano_id) {
          return `/pano/${n.pano_id}`;
        } else if (n.chapter_id && n.book_id) {
          // 🔥 PARAGRAF YORUMU YANITI MI YOKSA BÖLÜM YORUMU YANITI MI?
          if (hasParagraphTarget(n.paragraph_key)) {
            return `/kitap/${n.book_id}/bolum/${n.chapter_id}?openParaKey=${n.paragraph_key}&commentId=${n.comment_id || ''}`;
          } else if (hasParagraphTarget(n.paragraph_id)) {
            console.log('✅ Paragraf yorumu yanıtına gidiliyor:', n.paragraph_id);
            // Paragraf yorumu yanıtı - paragrafa git ve aç
            return `/kitap/${n.book_id}/bolum/${n.chapter_id}?openPara=${n.paragraph_id}&commentId=${n.comment_id || ''}`;
          } else {
            console.log('✅ Bölüm yorumu yanıtına gidiliyor');
            // Bölüm yorumu yanıtı - bölüm yorumlarına git
            return `/kitap/${n.book_id}/bolum/${n.chapter_id}?scrollTo=chapter-comments&commentId=${n.comment_id || ''}`;
          }
        } else if (n.book_id) {
          return `/kitap/${n.book_id}`;
        }
        return '#';

      case 'follow':
        return n.actor_username ? `/yazar/${n.actor_username}` : '#';

      case 'announcement':
        return n.announcement_id ? `/?duyuru=${encodeURIComponent(n.announcement_id)}` : '/';

      case 'streak_reward':
        return '/';

      default:
        return '#';
    }
  }
  function getNotificationText(n) {
    switch (n.type) {
      case 'vote': return 'eserini beğendi';
      case 'chapter_vote': return 'bölümünü beğendi';
      case 'comment':
        return n.chapter_id ? 'bölümüne yorum yaptı' : 'eserine yorum yaptı';
      case 'new_chapter': return 'yeni bölüm yayınladı';
      case 'library_add': return 'kitabını kütüphanesine ekledi';
      case 'pano_vote': return 'panonuzu beğendi';
      case 'pano_comment': return 'panonuza yorum yaptı';
      case 'comment_like': return 'yorumunu beğendi';
      case 'pano_comment_like': return 'pano yorumunu beğendi';
      case 'quote_vote': return 'alıntını beğendi';
      case 'quote_comment': return 'alıntına yorum yaptı';
      case 'quote_reply': return 'alıntı yorumuna yanıt verdi';
      case 'quote_comment_like': return 'alıntı yorumunu beğendi';
      case 'reply': return 'yorumunuza yanıt verdi';
      case 'follow': return 'seni takip etti';
      case 'announcement': return 'yeni bir duyuru yayınladı';
      case 'streak_reward': return 'pano serin için ödül kazandın! Ana sayfadan dokunup al';
      default: return 'bir aktivite gerçekleştirdi';
    }
  }

  function getNotificationIcon(n) {
    switch (n.type) {
      case 'vote': case 'chapter_vote': case 'pano_vote': case 'quote_vote': case 'comment_like': case 'pano_comment_like': case 'quote_comment_like': return '❤️';
      case 'comment': case 'pano_comment': case 'quote_comment': case 'quote_reply': return '💬';
      case 'new_chapter': return '🆕';
      case 'library_add': return '📚';
      case 'reply': return '↩️';
      case 'follow': return '👤';
      case 'announcement': return '📢';
      case 'streak_reward': return '🎁';
      default: return '🔔';
    }
  }

  const iconButton =
    'kl-press relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-gray-600 transition-colors hover:bg-gray-900/5 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-white/10 dark:hover:text-white';

  const formatNotifDate = (value) =>
    new Date(value).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  const closeSearch = () => {
    setShowSearch(false);
    setShowMobileSearch(false);
    setQuery('');
  };

  const renderSearchResults = () => (
    <div className="animate-pop-in overflow-hidden rounded-2xl border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] shadow-2xl">
      {searchResults.books.length === 0 && searchResults.users.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <NavIcon name="search" className="mx-auto mb-3 h-7 w-7 text-gray-300 dark:text-gray-600" />
          <p className="text-sm font-medium text-gray-500">“{query.trim()}” için sonuç yok</p>
        </div>
      ) : (
        <div className="max-h-[60vh] overflow-y-auto overscroll-contain p-2">
          {searchResults.books.length > 0 && (
            <div className="pb-1">
              <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-400">Eserler</p>
              {searchResults.books.map(b => (
                <Link
                  key={b.id}
                  href={`/kitap/${b.id}`}
                  onClick={closeSearch}
                  className="group flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-gray-100 dark:hover:bg-white/5"
                >
                  <div className="relative h-12 w-8 shrink-0 overflow-hidden rounded-md bg-gray-100 shadow-cover dark:bg-white/5">
                    <BookCoverImage src={b.cover_url} alt={b.title} fill className="object-cover" sizes="32px" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-gray-900 transition-colors group-hover:text-red-600 dark:text-white">{b.title}</p>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-gray-500">
                      <Username username={b.username} isAdmin={b.is_admin} isPremium={b.author_role === 'premium'} />
                      {b.co_author_name && (
                        <Username username={b.co_author_name} isAdmin={b.co_author_is_admin} isPremium={b.co_author_role === 'premium'} />
                      )}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}

          {searchResults.users.length > 0 && (
            <div className="border-t border-[color:var(--kl-border)] pt-1">
              <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-400">Yazarlar</p>
              {searchResults.users.map(u => (
                <Link
                  key={u.id}
                  href={`/yazar/${u.username}`}
                  onClick={closeSearch}
                  className="group flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-gray-100 dark:hover:bg-white/5"
                >
                  <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-red-50 text-sm font-bold text-red-600 dark:bg-red-500/10">
                    {u.avatar_url && u.avatar_url.includes('http') ? (
                      <Image src={u.avatar_url} alt={u.username} fill unoptimized sizes="36px" className="object-cover" />
                    ) : (
                      u.username?.[0]?.toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <Username
                      username={u.username}
                      isAdmin={u.is_admin}
                      isPremium={u.role === 'premium'}
                      className="text-sm font-semibold transition-colors group-hover:text-red-600"
                    />
                    {u.full_name && <p className="truncate text-xs text-gray-500">{u.full_name}</p>}
                  </div>
                </Link>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={handleSearchTrigger}
            className="mt-1 flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium text-red-600 transition-colors hover:bg-red-50 dark:hover:bg-red-500/10"
          >
            <span>Tüm sonuçları gör</span>
            <NavIcon name="arrowRight" className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );

  const renderNotification = (n, tone) => (
    <Link
      key={n.id}
      href={getNotificationLink(n)}
      onClick={() => setShowNotifs(false)}
      className="group relative flex items-start gap-3 rounded-xl p-3 pr-10 transition-colors hover:bg-gray-100 dark:hover:bg-white/5"
    >
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm ${
          tone === 'social'
            ? 'bg-sky-50 font-bold text-sky-600 dark:bg-sky-500/10 dark:text-sky-300'
            : 'bg-red-50 dark:bg-red-500/10'
        }`}
      >
        {tone === 'social' ? n.actor_username?.[0]?.toUpperCase() || 'U' : getNotificationIcon(n)}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] leading-snug text-gray-700 dark:text-gray-200">
          <span className="font-semibold text-gray-900 dark:text-white">@{n.actor_username}</span>{' '}
          {getNotificationText(n)}
        </p>
        {(n.book_title || n.pano_title) && (
          <p className="mt-0.5 truncate font-serif text-[13px] italic text-gray-500">
            “{n.book_title || n.pano_title}
            {n.chapter_title && ` · ${n.chapter_title}`}”
          </p>
        )}
        <p className="mt-1 text-[11px] text-gray-400">{formatNotifDate(n.created_at)}</p>
      </div>
      {!n.is_read && <span className="absolute right-4 top-4 h-2 w-2 rounded-full bg-red-600 group-hover:hidden" />}
      <button
        onClick={(e) => deleteNotification(e, n.id)}
        className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full text-gray-400 opacity-100 transition-all hover:bg-red-600 hover:text-white md:opacity-0 md:group-hover:opacity-100"
        title="Bildirimi Sil"
        aria-label="Bildirimi sil"
      >
        <NavIcon name="trash" className="h-3.5 w-3.5" />
      </button>
    </Link>
  );

  const visibleNotifs = notifTab === 'social' ? socialNotifs : activityNotifs;
  const isDark = resolvedTheme === 'dark';

  return (
    <nav data-kl className="kl-glass sticky top-0 z-[100] h-16 w-full border-b border-[color:var(--kl-border)] transition-colors">
      <div className="mx-auto flex h-full max-w-7xl items-center gap-2 px-3 md:gap-4 md:px-6">
        {/* LOGO */}
        <NextLink href="/" className={`group flex shrink-0 items-center gap-1.5 ${showLogoOnDesktop ? '' : 'lg:hidden'}`} aria-label="KitapLab ana sayfa">
          <span className="relative block h-9 w-9 md:h-10 md:w-10">
            <Image
              src="/logo-gunduz.png"
              alt=""
              width={40}
              height={40}
              sizes="40px"
              className="h-full w-full object-contain transition-transform duration-300 ease-smooth group-hover:-rotate-6 dark:hidden"
              priority
            />
            <Image
              src="/logo-gece.png"
              alt=""
              width={40}
              height={40}
              sizes="40px"
              className="hidden h-full w-full object-contain transition-transform duration-300 ease-smooth group-hover:-rotate-6 dark:block"
              priority
            />
          </span>
          <span className="font-display text-[21px] font-extrabold leading-none tracking-tight md:text-[22px]">
            <span className="text-gray-900 dark:text-white">Kitap</span>
            <span className="bg-gradient-to-r from-red-500 to-orange-400 bg-clip-text text-transparent">Lab</span>
          </span>
        </NextLink>

        <div className="flex-1 lg:hidden" />

        {/* ARAMA - Masaüstü */}
        <div className="relative hidden w-full max-w-[18rem] md:block lg:max-w-md" ref={searchRef}>
          <NavIcon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSearchTrigger();
              if (e.key === 'Escape') setShowSearch(false);
            }}
            placeholder="Kitap, yazar veya kategori ara"
            aria-label="Eser veya yazar ara"
            className="h-10 w-full rounded-full border border-transparent bg-gray-900/[0.05] pl-10 pr-4 text-sm text-gray-900 outline-none transition-all duration-200 placeholder:text-gray-400 focus:border-[color:var(--kl-border)] focus:bg-[color:var(--kl-surface)] focus:shadow-md dark:bg-white/[0.07] dark:text-white"
          />
          {showSearch && (
            <div className="absolute left-0 right-0 top-12 z-[110] min-w-[22rem]">{renderSearchResults()}</div>
          )}
        </div>

        <div className="hidden flex-1 lg:block" />

        {/* SAĞ MENÜ */}
        <div className="flex items-center gap-0.5 md:gap-1">
          <button
            type="button"
            onClick={() => setShowMobileSearch(!showMobileSearch)}
            className={`${iconButton} md:hidden`}
            aria-label="Ara"
          >
            <NavIcon name={showMobileSearch ? 'close' : 'search'} className="h-5 w-5" />
          </button>

          {user ? (
            <>
              {/* BİLDİRİMLER */}
              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={toggleNotifications}
                  className={`${iconButton} ${showNotifs ? 'bg-gray-900/5 text-gray-900 dark:bg-white/10 dark:text-white' : ''}`}
                  aria-label="Bildirimler"
                  aria-expanded={showNotifs}
                >
                  <NavIcon name="bell" className="h-5 w-5" />
                  {totalAlerts > 0 && (
                    <span className="absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-[color:var(--kl-bg)]">
                      {totalAlerts > 99 ? '99+' : totalAlerts}
                    </span>
                  )}
                </button>

                {showNotifs && (
                  <div className="animate-pop-in fixed left-2 right-2 top-[68px] z-[120] flex max-h-[calc(100dvh-160px)] flex-col overflow-hidden rounded-2xl border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] shadow-2xl md:absolute md:left-auto md:right-0 md:top-12 md:max-h-[560px] md:w-[400px]">
                    <div className="flex items-center justify-between gap-2 border-b border-[color:var(--kl-border)] px-4 py-3">
                      <div>
                        <p className="font-display text-lg font-bold leading-tight text-gray-900 dark:text-white">Bildirimler</p>
                        <p className="text-xs text-gray-500">Son 7 gün · {notifications.length} bildirim</p>
                      </div>
                      <div className="flex items-center gap-1">
                        {(notifications.length > 0 || isClearingNotifications) && (
                          <button
                            type="button"
                            onClick={clearNotifications}
                            disabled={isClearingNotifications}
                            className="rounded-full px-3 py-1.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-red-500/10"
                          >
                            {isClearingNotifications ? 'Temizleniyor…' : 'Tümünü temizle'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowNotifs(false)}
                          className="flex h-8 w-8 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10 dark:hover:text-white"
                          aria-label="Kapat"
                        >
                          <NavIcon name="close" className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {invites.length > 0 && (
                      <div className="border-b border-[color:var(--kl-border)] bg-amber-50/70 p-3 dark:bg-amber-400/[0.06]">
                        <p className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-amber-700 dark:text-amber-300">
                          <NavIcon name="users" className="h-3.5 w-3.5" /> Ortak yazarlık davetleri
                        </p>
                        <div className="space-y-2">
                          {invites.map(inv => (
                            <div key={inv.id} className="rounded-xl border border-amber-200/70 bg-[color:var(--kl-surface)] p-3 dark:border-amber-400/15">
                              <p className="mb-3 text-[13px] leading-relaxed text-gray-700 dark:text-gray-200">
                                <span className="font-semibold text-gray-900 dark:text-white">@{inv.username}</span> seni{' '}
                                <span className="font-serif italic">“{inv.title}”</span> kitabına ortak yazar olarak davet ediyor.
                              </p>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => respondToInvite(inv.id, true)}
                                  className="kl-press flex-1 rounded-full bg-gray-900 py-2 text-xs font-semibold text-white transition-colors hover:bg-gray-800 dark:bg-white dark:text-gray-900"
                                >
                                  Kabul et
                                </button>
                                <button
                                  type="button"
                                  onClick={() => respondToInvite(inv.id, false)}
                                  className="kl-press flex-1 rounded-full bg-gray-100 py-2 text-xs font-semibold text-gray-700 transition-colors hover:bg-red-50 hover:text-red-600 dark:bg-white/10 dark:text-gray-200"
                                >
                                  Reddet
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex gap-1 px-3 pt-3">
                      {[
                        { id: 'activity', label: 'Aktivite', count: activityNotifs.length },
                        { id: 'social', label: 'Sosyal', count: socialNotifs.length },
                      ].map(tab => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setNotifTab(tab.id)}
                          className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
                            notifTab === tab.id
                              ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                              : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-white/5'
                          }`}
                        >
                          {tab.label}
                          <span className={`text-xs ${notifTab === tab.id ? 'opacity-70' : 'text-gray-400'}`}>{tab.count}</span>
                        </button>
                      ))}
                    </div>

                    <div className="min-h-[200px] flex-1 overflow-y-auto overscroll-contain p-2">
                      {visibleNotifs.length === 0 ? (
                        <div className="flex h-full min-h-[200px] flex-col items-center justify-center text-center">
                          <NavIcon name={notifTab === 'social' ? 'users' : 'bell'} className="mb-3 h-8 w-8 text-gray-300 dark:text-gray-600" />
                          <p className="text-sm text-gray-500">
                            {notifTab === 'social' ? 'Son 7 günde sosyal aktivite yok' : 'Son 7 günde aktivite yok'}
                          </p>
                        </div>
                      ) : (
                        visibleNotifs.map(n => renderNotification(n, notifTab))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* PROFİL MENÜSÜ */}
              <div className="relative ml-1" ref={profileMenuRef}>
                <button
                  type="button"
                  onClick={() => setShowProfileMenu(!showProfileMenu)}
                  className="kl-press flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-red-600 text-xs font-bold uppercase text-white ring-2 ring-transparent transition-all hover:ring-red-600/30 md:h-10 md:w-10"
                  aria-label="Profil menüsü"
                  aria-expanded={showProfileMenu}
                >
                  {userProfile?.avatar_url && userProfile.avatar_url.includes('http') ? (
                    <Image
                      src={userProfile.avatar_url}
                      alt="Profil"
                      width={40}
                      height={40}
                      unoptimized
                      className="h-full w-full object-cover"
                      priority
                    />
                  ) : (
                    user.email[0].toUpperCase()
                  )}
                </button>

                {showProfileMenu && (
                  <div className="animate-pop-in absolute right-0 top-12 z-[150] w-64 overflow-hidden rounded-2xl border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] shadow-2xl">
                    <div className="border-b border-[color:var(--kl-border)] px-4 py-3.5">
                      <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">
                        {userProfile?.username || user.email.split('@')[0]}
                      </p>
                      <p className="truncate text-xs text-gray-500">{user.email}</p>
                    </div>

                    <div className="p-1.5">
                      {[
                        { href: '/profil', label: 'Profilim', icon: 'user' },
                        { href: '/ayarlar', label: 'Ayarlar', icon: 'settings' },
                        { href: '/kurallar', label: 'Topluluk Kuralları', icon: 'rules' },
                        { href: '/kvkk', label: 'KVKK Metni', icon: 'shield' },
                        { href: '/iletisim', label: 'Destek ve İletişim', icon: 'help' },
                      ].map(item => (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setShowProfileMenu(false)}
                          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-gray-700 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:text-gray-200 dark:hover:bg-white/5 dark:hover:text-white"
                        >
                          <NavIcon name={item.icon} className="h-[18px] w-[18px] text-gray-400" />
                          {item.label}
                        </Link>
                      ))}

                      <Link
                        href="/premium"
                        onClick={() => setShowProfileMenu(false)}
                        className="mt-1 flex w-full items-center gap-3 rounded-xl bg-gradient-to-r from-amber-50 to-orange-50 px-3 py-2.5 text-sm font-semibold text-amber-800 transition-colors hover:from-amber-100 hover:to-orange-100 dark:from-amber-400/10 dark:to-orange-400/5 dark:text-amber-300"
                      >
                        <span className="relative h-[18px] w-[18px] overflow-hidden rounded-full ring-1 ring-amber-300">
                          <Image src="/labcoin.jpg" alt="" fill sizes="18px" className="object-cover" />
                        </span>
                        Plus / Premium
                      </Link>

                      <div className="my-1.5 h-px bg-[color:var(--kl-border)]" />

                      <button
                        type="button"
                        onClick={() => {
                          setShowProfileMenu(false);
                          handleLogout();
                        }}
                        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-red-600 transition-colors hover:bg-red-50 dark:hover:bg-red-500/10"
                      >
                        <NavIcon name="logout" className="h-[18px] w-[18px]" />
                        Çıkış yap
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <NextLink
              href="/giris"
              className="kl-press ml-1 rounded-full bg-gray-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-gray-800 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-100"
            >
              Giriş yap
            </NextLink>
          )}

          <button
            type="button"
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            className={iconButton}
            aria-label={isDark ? 'Aydınlık temaya geç' : 'Karanlık temaya geç'}
          >
            <span className="relative block h-5 w-5">
              <NavIcon
                name="sun"
                className={`absolute inset-0 h-5 w-5 transition-all duration-500 ease-smooth ${isDark ? 'rotate-0 scale-100 opacity-100' : '-rotate-90 scale-50 opacity-0'}`}
              />
              <NavIcon
                name="moon"
                className={`absolute inset-0 h-5 w-5 transition-all duration-500 ease-smooth ${isDark ? 'rotate-90 scale-50 opacity-0' : 'rotate-0 scale-100 opacity-100'}`}
              />
            </span>
          </button>
        </div>
      </div>

      {/* ARAMA - Mobil */}
      {showMobileSearch && (
        <div ref={mobileSearchRef} className="kl-glass animate-pop-in fixed left-0 top-16 z-[200] w-full border-b border-[color:var(--kl-border)] p-3 md:hidden">
          <div className="relative">
            <NavIcon name="search" className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearchTrigger()}
              placeholder="Eser veya yazar ara"
              aria-label="Eser veya yazar ara"
              className="h-11 w-full rounded-full border border-[color:var(--kl-border)] bg-[color:var(--kl-surface)] pl-11 pr-4 text-base text-gray-900 outline-none transition-shadow focus:shadow-md dark:text-white"
              autoFocus
            />
          </div>
          {showSearch && <div className="mt-2">{renderSearchResults()}</div>}
        </div>
      )}
    </nav>
  );
}
