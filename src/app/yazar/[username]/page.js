'use client';

import { useEffect, useState } from 'react';
import PageSkeleton from '@/components/PageSkeleton';
import ProfileTabs from '@/components/ProfileTabs';
import { useParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import Link from 'next/link';
import toast from 'react-hot-toast';
import Username from '@/components/Username';
import { useRouter } from 'next/navigation';
import PanoModal from '@/components/PanoModal'; 
import Image from 'next/image';
import BookCoverImage from '@/components/BookCoverImage';
import { ProfileBadges } from '@/components/Badges';
import AdminLabCoinManager from '@/components/AdminLabCoinManager';
import AdminBanDialog, { formatBanUntil, isCurrentlyBanned } from '@/components/AdminBanDialog';
import { friendlyModerationError, reportContent, useBlocks } from '@/lib/blocks';
import { buildBadgeStats, EMPTY_BADGE_STATS, fetchProfileBadgeCounts } from '@/lib/badges';
import { getMobileProfileBannerUrl } from '@/lib/profileBannerUrls';
import ProfileQuotes from '@/components/ProfileQuotes';
import { StreakStat } from '@/components/PanoStreak';

// --- YARDIMCI: SAYI FORMATLAMA ---
function formatNumber(num) {
  if (!num) return 0;
  if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
  return num;
}

function preloadProfileImages(urls) {
  return Promise.all(
    urls.filter(Boolean).map((url) => new Promise((resolve) => {
      const image = new window.Image();
      image.onload = resolve;
      image.onerror = resolve;
      image.src = url;
    }))
  );
}

export default function YazarProfili() {
  const router = useRouter();
  const { username } = useParams();

  const [currentUser, setCurrentUser] = useState(null);
  const [author, setAuthor] = useState(null);
  const [books, setBooks] = useState([]);
  const [panos, setPanos] = useState([]);

  // ✅ KUPALAR
  const [trophies, setTrophies] = useState([]);
  const [badgeStats, setBadgeStats] = useState(EMPTY_BADGE_STATS);

  // Listeler
  const [followersWithProfiles, setFollowersWithProfiles] = useState([]);
  const [followingWithProfiles, setFollowingWithProfiles] = useState([]);
  const [isFollowing, setIsFollowing] = useState(false);

  const [activeTab, setActiveTab] = useState('eserler');
  const [modalType, setModalType] = useState(null);
  const [selectedPano, setSelectedPano] = useState(null);

  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [loadedBannerUrl, setLoadedBannerUrl] = useState('');
  const [showBanDialog, setShowBanDialog] = useState(false);
  const { isBlocked, blockUser, unblockUser } = useBlocks();

  const [adminEmails, setAdminEmails] = useState([]);

  // YENİ PANO STATE'LERİ
  const [showAddPano, setShowAddPano] = useState(false);
  const [newPanoTitle, setNewPanoTitle] = useState('');
  const [newPanoContent, setNewPanoContent] = useState('');
  const [selectedBookForPano, setSelectedBookForPano] = useState(null);
  const [selectedChapterForPano, setSelectedChapterForPano] = useState(null);
  const [panoChapters, setPanoChapters] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // ... diğer statelerin altına
  const [showWarningModal, setShowWarningModal] = useState(false);
  const [warningReason, setWarningReason] = useState('');

  useEffect(() => {
    async function load() {
      // HIZ: Birbirinden bağımsız bütün sorgular aynı anda gönderilir
      // (eskiden ~9 sorgu sırayla bekleniyordu).
      const [{ data: { session } }, { data: adminList }, { data: p }] = await Promise.all([
        supabase.auth.getSession(),
        supabase.from('announcement_admins').select('user_email'),
        supabase.from('profiles').select('*').eq('username', username).single(),
      ]);

      const user = session?.user || null;
      setCurrentUser(user);
      const emails = adminList?.map(a => a.user_email) || [];
      setAdminEmails(emails);
      if (user && emails.includes(user.email)) setIsAdmin(true);

      if (!p) {
        setLoading(false);
        return;
      }

      // Eğer kendi profilimse yönlendir
      if (user && user.id === p.id) {
        router.replace('/profil');
        return;
      }

      const authorBannerUrls = {
        desktop: p.banner_url || '',
        mobile: getMobileProfileBannerUrl(p.banner_url || '')
      };
      const activeBannerUrl = window.matchMedia('(min-width: 768px)').matches
        ? authorBannerUrls.desktop
        : authorBannerUrls.mobile;
      // Görseller arka planda yüklenir; sayfa onları beklemez.
      preloadProfileImages([p.avatar_url, activeBannerUrl]).then(() => setLoadedBannerUrl(authorBannerUrls.desktop));

      setIsOwner(user && (user.id === p.id || user.email === p.email));
      setAuthor(p);

      const oneWeekAgo = new Date(Date.now() - (7 * 24 * 60 * 60 * 1000)).toISOString();
      const [
        { data: rawBooks },
        badgeCounts,
        { data: authorPanos },
        { data: trophyData },
        { data: followersData },
        { data: followingData },
      ] = await Promise.all([
        // --- KİTAPLAR (ORTAK YAZAR DESTEKLİ) ---
        supabase
          .from('books')
          .select('*, total_comment_count, total_votes, chapters(id, views, word_count, is_draft)')
          .or(`user_id.eq.${p.id},and(co_author_id.eq.${p.id},co_author_status.eq.accepted)`)
          .order('created_at', { ascending: false }),
        fetchProfileBadgeCounts(supabase, p.id),
        // --- PANOLAR (son 1 hafta) ---
        supabase
          .from('panolar')
          .select('*, books(title, cover_url, is_draft), chapters(id, title, is_draft)')
          .eq('user_email', p.email)
          .or(`created_at.gte.${oneWeekAgo},expires_at.gt.${new Date().toISOString()}`)
          .order('created_at', { ascending: false }),
        // --- KUPALAR ---
        supabase
          .from('event_participants')
          .select(`
            id,
            placement,
            is_champion,
            event:events!event_participants_event_id_fkey(id, title, image_url, end_date)
          `)
          .eq('user_email', p.email)
          .or('is_champion.eq.true,placement.in.(1,2,3)'),
        // --- TAKİPÇİLER ---
        supabase
          .from('author_follows')
          .select(`
            follower_id,
            profiles:follower_id ( username, full_name, avatar_url, email, role )
          `)
          .eq('followed_id', p.id),
        // --- TAKİP ETTİKLERİ ---
        supabase
          .from('author_follows')
          .select(`
            followed_id,
            profiles:followed_id ( username, full_name, avatar_url, email, role )
          `)
          .eq('follower_id', p.id),
      ]);

      const b = (rawBooks || [])
        .filter(book =>
          book.chapters &&
          book.chapters.some(chapter => !chapter.is_draft) &&
          !book.is_draft
        )
        .map(book => ({
          ...book,
          totalComments: book.total_comment_count || 0,
          totalVotes: book.total_votes || 0,
          totalViews: book.chapters
            .filter(chapter => !chapter.is_draft)
            .reduce((sum, c) => sum + (c.views || 0), 0),
        }));
      setBooks(b);
      setBadgeStats(buildBadgeStats(b, badgeCounts));

      const publicPanos = authorPanos?.filter(pano =>
        (!pano.book_id || (pano.books && !pano.books.is_draft)) &&
        (!pano.chapter_id || (pano.chapters && !pano.chapters.is_draft))
      );
      setPanos(publicPanos?.map(pano => ({ ...pano, profiles: p })) || []);
      setTrophies((trophyData || []).sort((x, y) => (x.placement || 1) - (y.placement || 1)));

      const mapFollow = (item) => ({
        ...item,
        username: item.profiles?.username || 'Gizli Kullanıcı',
        full_name: item.profiles?.full_name,
        avatar_url: item.profiles?.avatar_url,
        role: item.profiles?.role,
        is_admin: emails.includes(item.profiles?.email)
      });
      setFollowersWithProfiles(followersData?.map(mapFollow) || []);
      setFollowingWithProfiles(followingData?.map(mapFollow) || []);

      if (user) {
        setIsFollowing(Boolean(followersData?.some(f => f.follower_id === user.id)));
      }

      setLoading(false);
    }
    load();
  }, [username, router]);

  // BÖLÜMLERİ GETİR (Pano Ekleme)
  useEffect(() => {
    if (!selectedBookForPano) return;
    async function fetchChaps() {
      const { data } = await supabase
        .from('chapters')
        .select('id, title, order_no')
        .eq('book_id', selectedBookForPano.id)
        .eq('is_draft', false)
        .order('order_no', { ascending: true });
      setPanoChapters(data || []);
    }
    fetchChaps();
  }, [selectedBookForPano]);

  // PANO EKLE
  async function handleAddPano(e) {
    e.preventDefault();
    if (!newPanoTitle.trim() || !newPanoContent.trim() || !selectedBookForPano) return toast.error("Eksik alan bırakma!");

    setIsSubmitting(true);
    const { data, error } = await supabase.from('panolar').insert({
      title: newPanoTitle.trim(),
      content: newPanoContent.trim(),
      book_id: selectedBookForPano.id,
      chapter_id: selectedChapterForPano?.id || null,
      user_email: currentUser.email,
      username: author.username
    }).select('*, books(title, cover_url), chapters(id, title)').single();

    if (!error) {
      const newPanoWithProfile = { ...data, profiles: author };
      setPanos([newPanoWithProfile, ...panos]);

      setNewPanoTitle(''); setNewPanoContent(''); setSelectedBookForPano(null); setSelectedChapterForPano(null);
      setShowAddPano(false);
    } else {
      const errorText = `${error.message || ''} ${error.details || ''}`.toLowerCase();
      toast.error(
        errorText.includes('pano_daily_limit_reached')
          ? "Bugünkü 5 pano hakkın doldu. Yarın tekrar pano oluşturabilirsin."
          : "Hata: " + error.message
      );
    }
    setIsSubmitting(false);
  }

  // --- YENİ TAKİP ET FONKSİYONU (ID İLE) ---
  async function handleFollow() {
    if (!currentUser) return toast.error("Önce giriş yapmalısın.");

    // Bildirim için kendi adımızı alalım
    const { data: myProfile } = await supabase.from('profiles').select('username').eq('id', currentUser.id).single();
    const myUsername = myProfile?.username || 'Biri';

    // ID ile takip kaydı oluştur
    const { error } = await supabase.from('author_follows').insert({
      follower_id: currentUser.id, // Benim ID
      followed_id: author.id       // Yazarın ID
    });

    if (!error) {
      setIsFollowing(true);

      // State'i güncelle (Listeye beni ekle)
      setFollowersWithProfiles(prev => [...prev, {
        follower_id: currentUser.id,
        username: myUsername,
        full_name: myProfile?.full_name,
        avatar_url: myProfile?.avatar_url,
        is_admin: adminEmails.includes(currentUser.email)
      }]);


      // Bildirim gönder
      await supabase.from('notifications').insert({
        recipient_email: author.email,
        actor_username: myUsername,
        type: 'follow',
        book_title: null,
        is_read: false,
        created_at: new Date()
      });
    } else {
      toast.error(friendlyModerationError(error, "Hata oluştu"));
    }
  }

  // --- YENİ TAKİBİ BIRAK FONKSİYONU (ID İLE) ---
  async function handleUnfollow() {
    const { error } = await supabase.from('author_follows').delete()
      .eq('follower_id', currentUser.id) // Benim ID
      .eq('followed_id', author.id);     // Yazarın ID

    if (!error) {
      setIsFollowing(false);
      // Listeden kendimi çıkar
      setFollowersWithProfiles(prev => prev.filter(f => f.follower_id !== currentUser.id));
    } else {
      toast.error("Hata oluştu");
    }
  }

  function handleBan() {
    setShowBanDialog(true);
  }

  async function handleBlockToggle() {
    if (!author) return;
    if (isBlocked(author.id)) {
      await unblockUser(author.id, author.username);
      return;
    }
    if (!confirm(`@${author.username} engellensin mi? Yorumlarını ve panolarını görmezsin, seni takip edemez ve içeriklerine yorum yapamaz.`)) return;
    const ok = await blockUser({ id: author.id, username: author.username });
    if (ok) {
      setIsFollowing(false);
      // Bu profilin takipçilerinden ben, takip ettiklerinden de ben çıkarım (takipler iki yönlü silindi)
      setFollowersWithProfiles((prev) => prev.filter((f) => f.follower_id !== currentUser?.id));
      setFollowingWithProfiles((prev) => prev.filter((f) => f.followed_id !== currentUser?.id));
    }
  }

  // --- UYARI GÖNDERME FONKSİYONU ---
  async function handleSendWarning() {
    if (!warningReason.trim()) return toast.error("Bir sebep yazmalısın!");

    // 1. Veritabanına kaydet
    const { error } = await supabase.from('warnings').insert({
      user_id: author.id,      // Kime? (Yazarın ID'si)
      admin_id: currentUser.id, // Kimden? (Senin ID'n)
      reason: warningReason.trim()
    });

    if (!error) {
      toast.success("⚠️ Uyarı gönderildi! Kullanıcı anında görecek.");
      setShowWarningModal(false);
      setWarningReason('');
    } else {
      toast.error("Hata: " + error.message);
    }
  }

  // Listeden Silme
  const removePanoFromList = (panoId) => {
    setPanos(prev => prev.filter(p => p.id !== panoId));
  };

  // Karttan Silme (Admin/Sahip)
  async function handleDeletePanoManual(panoId, e) {
    if (e) e.stopPropagation();
    if (!confirm("Bu panoyu silmek istediğine emin misin?")) return;

    const { error } = await supabase.from('panolar').delete().eq('id', panoId);
    if (error) {
      toast.error("Hata oluştu.");
    } else {
      removePanoFromList(panoId);
    }
  }

  if (loading) return (
    <PageSkeleton variant="profile" />
  );

  if (!author) return <div className="py-40 text-center font-black">Yazar bulunamadı.</div>;

  return (
    <div className="min-h-screen py-6 md:py-20 px-4 md:px-6 bg-[#fafafa] dark:bg-black transition-colors">

      {/* ✅ PANO MODAL */}
      <PanoModal
        selectedPano={selectedPano}
        onClose={() => setSelectedPano(null)}
        user={currentUser}
        adminEmails={adminEmails}
        isAdmin={isAdmin}
        isOwner={isOwner || (selectedPano && currentUser && selectedPano.user_email === currentUser.email)}
        onDelete={removePanoFromList}
      />

      <div className="max-w-6xl mx-auto">
        {/* HEADER */}
        <header className={`relative mb-8 grid overflow-hidden rounded-3xl border shadow-sm md:mb-12 md:rounded-[4rem] dark:border-white/5 ${author.banner_url ? 'bg-zinc-950' : 'bg-gradient-to-br from-red-700 via-red-600 to-black'}`}>
          <div className="absolute inset-0 overflow-hidden">
            {author.banner_url && (
              <picture className="absolute inset-0 block">
                <source media="(min-width: 768px)" srcSet={author.banner_url} />
                <img
                  src={getMobileProfileBannerUrl(author.banner_url)}
                  alt={`${author.username} profil kapak fotoğrafı`}
                  loading="eager"
                  fetchPriority="high"
                  decoding="async"
                  onLoad={() => setLoadedBannerUrl(author.banner_url)}
                  className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${loadedBannerUrl === author.banner_url ? 'opacity-100' : 'opacity-0'}`}
                />
              </picture>
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-black/0 via-black/15 to-black/85" />
          </div>

          {/* Kapak, düzenleyicide seçilen oranla birebir gösterilir: mobilde 1080x1300, masaüstünde 16:9 */}
          {author.banner_url ? (
            <div aria-hidden="true" className="pointer-events-none aspect-[1080/1300] w-full [grid-area:1/1] md:aspect-video" />
          ) : (
            <div className="relative h-36 md:h-52" />
          )}
          <div className={`relative p-6 text-white md:p-10 ${author.banner_url ? 'self-end pt-24 [grid-area:1/1] md:pt-24' : 'pt-0 md:pt-0'}`}>
          <div className="flex flex-col items-center gap-5 md:gap-6">
            <div className={`relative z-10 ${author.banner_url ? '' : '-mt-12 md:-mt-16'} w-24 h-24 md:w-32 md:h-32 bg-gray-100 dark:bg-zinc-900 rounded-2xl md:rounded-[2.5rem] border-4 border-white dark:border-zinc-950 shadow-xl overflow-hidden flex items-center justify-center font-black text-2xl md:text-3xl shrink-0 mx-auto`}>
              {author.avatar_url ? <img src={author.avatar_url} loading="eager" fetchPriority="high" decoding="async" className="w-full h-full object-cover" alt="" /> : author.username[0].toUpperCase()}
            </div>

            <div className="w-full">
              <div className="flex flex-col items-center justify-center gap-4 mb-4">
                <div className="text-center">
                  <h1 className="text-2xl md:text-3xl font-black uppercase dark:text-white tracking-tighter">{author.full_name || author.username}</h1>
                  <div className="flex justify-center mt-1">
                    <Username
                      username={author.username}
                      isAdmin={author.role === 'admin'}
                      isPremium={author.role === 'premium'}
                      className="text-xs text-gray-400 uppercase italic"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 justify-center">
                  {currentUser && currentUser.id !== author.id && !isBlocked(author.id) && (
                    <button
                      onClick={isFollowing ? handleUnfollow : handleFollow}
                      className={`px-6 md:px-8 py-2 md:py-2.5 rounded-full text-[9px] md:text-[10px] font-black uppercase tracking-widest transition-all ${
                        isFollowing
                          ? 'bg-gray-100 dark:bg-white/5 text-gray-500 hover:text-red-600'
                          : 'bg-red-600 text-white shadow-lg shadow-red-600/20 active:scale-95'
                      }`}
                    >
                      {isFollowing ? 'Takibi Bırak' : 'Takip Et ➕'}
                    </button>
                  )}

                  {currentUser && currentUser.id !== author.id && (
                    <>
                      {author.role !== 'admin' && !adminEmails.includes(author.email) && (
                        <button
                          onClick={handleBlockToggle}
                          className={`px-4 md:px-6 py-2 md:py-2.5 rounded-full text-[9px] md:text-[10px] font-black uppercase tracking-widest transition-all ${
                            isBlocked(author.id)
                              ? 'bg-gray-900 text-white dark:bg-white dark:text-black'
                              : 'bg-gray-100 dark:bg-white/5 text-gray-500 hover:text-red-600'
                          }`}
                        >
                          {isBlocked(author.id) ? 'Engeli Kaldır' : 'Engelle 🚫'}
                        </button>
                      )}
                      <button
                        onClick={() => reportContent({ type: 'user', id: author.id, snapshot: `@${author.username}` })}
                        className="px-4 md:px-6 py-2 md:py-2.5 rounded-full text-[9px] md:text-[10px] font-black uppercase tracking-widest transition-all bg-gray-100 dark:bg-white/5 text-gray-500 hover:text-red-600"
                      >
                        Şikayet Et
                      </button>
                    </>
                  )}

                  {isAdmin && (
                    <>
                      {/* 👇 YENİ EKLENEN UYARI BUTONU */}
                      <button
                        onClick={() => setShowWarningModal(true)}
                        className="px-4 md:px-6 py-2 md:py-2.5 rounded-full text-[9px] md:text-[10px] font-black uppercase tracking-widest transition-all shadow-lg bg-yellow-500 text-black hover:bg-yellow-400 hover:scale-105 active:scale-95"
                      >
                        ⚠️ UYAR
                      </button>

                      {/* MEVCUT BAN BUTONU */}
                      <button
                        onClick={handleBan}
                        className={`px-4 md:px-6 py-2 md:py-2.5 rounded-full text-[9px] md:text-[10px] font-black uppercase tracking-widest transition-all shadow-lg ${
                          isCurrentlyBanned(author)
                            ? 'bg-green-600 text-white'
                            : 'bg-black dark:bg-white text-white dark:text-black hover:bg-red-600 hover:text-white'
                        }`}
                      >
                        {isCurrentlyBanned(author) ? `Yasaklı · ${formatBanUntil(author)}` : 'Banla 🔨'}
                      </button>

                      {showBanDialog && (
                        <AdminBanDialog
                          target={author}
                          onClose={() => setShowBanDialog(false)}
                          onDone={(profile) => profile && setAuthor((prev) => ({ ...prev, ...profile }))}
                        />
                      )}

                      {/* 👇 UYARI MODALI (PENCERESİ) */}
                      {showWarningModal && (
                        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in zoom-in duration-200" onClick={(e) => e.stopPropagation()}>
                          <div className="bg-white dark:bg-[#111] w-full max-w-sm rounded-3xl p-6 border border-yellow-500/30 shadow-2xl relative">
                            <div className="flex items-center gap-3 mb-4">
                              <div className="w-10 h-10 bg-yellow-500/20 rounded-full flex items-center justify-center text-xl">⚠️</div>
                              <div>
                                <h3 className="text-sm font-black uppercase dark:text-white">Kullanıcıyı Uyar</h3>
                                <p className="text-[10px] text-gray-500">Bu mesaj kullanıcının ekranını kilitleyecek.</p>
                              </div>
                            </div>

                            <textarea
                              value={warningReason}
                              onChange={e => setWarningReason(e.target.value)}
                              placeholder="Neden uyarıyorsun? (Örn: Küfürlü yorum yapma!)"
                              className="w-full h-24 p-4 bg-gray-50 dark:bg-black border dark:border-white/10 rounded-xl text-xs outline-none focus:border-yellow-500 resize-none mb-4"
                              autoFocus
                            />

                            <div className="flex gap-3">
                              <button
                                onClick={() => setShowWarningModal(false)}
                                className="flex-1 py-3 bg-gray-100 dark:bg-white/5 text-gray-500 rounded-xl text-[10px] font-black uppercase hover:bg-gray-200 dark:hover:bg-white/10 transition-colors"
                              >
                                İptal
                              </button>
                              <button
                                onClick={handleSendWarning}
                                className="flex-1 py-3 bg-yellow-500 text-black rounded-xl text-[10px] font-black uppercase hover:bg-yellow-400 shadow-lg shadow-yellow-500/20 transition-all active:scale-95"
                              >
                                GÖNDER 🚀
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap justify-center gap-x-4 gap-y-3 sm:gap-x-6 md:gap-12 border-t dark:border-white/5 pt-6 md:pt-8 mt-4 md:mt-6 w-full">
                <div className="text-center"><p className="text-xl md:text-2xl font-black">{books.length}</p><p className="text-[8px] md:text-[9px] uppercase opacity-40 tracking-widest">Eser</p></div>
                <div className="text-center"><p className="text-xl md:text-2xl font-black">{panos.length}</p><p className="text-[8px] md:text-[9px] uppercase opacity-40 tracking-widest">Pano</p></div>

                <StreakStat userId={author?.id} labelClassName="text-[8px] md:text-[9px] uppercase opacity-40 tracking-widest" />

                {/* ✅ KUPA SAYISI */}
                <div className="text-center"><p className="text-xl md:text-2xl font-black">{trophies.length}</p><p className="text-[8px] md:text-[9px] uppercase opacity-40 tracking-widest">Kupa</p></div>

                <button onClick={() => setModalType('followers')} className="text-center outline-none"><p className="text-xl md:text-2xl font-black">{followersWithProfiles.length}</p><p className="text-[8px] md:text-[9px] uppercase opacity-40 tracking-widest underline decoration-red-600/20">Takipçi</p></button>
                <button onClick={() => setModalType('following')} className="text-center outline-none"><p className="text-xl md:text-2xl font-black">{followingWithProfiles.length}</p><p className="text-[8px] md:text-[9px] uppercase opacity-40 tracking-widest underline decoration-red-600/20">Takip</p></button>
              </div>
            </div>
          </div>
          </div>
        </header>

        {isAdmin && (
          <AdminLabCoinManager
            targetUserId={author.id}
            targetUsername={author.username}
          />
        )}

        <ProfileTabs
          tabs={['eserler', 'panolar', 'alıntılar', 'rozetler', 'kupalar', 'hakkında']}
          active={activeTab}
          onChange={setActiveTab}
        />

        <div className="min-h-[300px]">
          {activeTab === 'rozetler' ? (
            <ProfileBadges stats={badgeStats} />
          ) : activeTab === 'hakkında' ? (
            <div className="p-6 md:p-8 bg-white dark:bg-white/5 rounded-2xl md:rounded-3xl border dark:border-white/5 flex flex-col items-start gap-6 animate-in fade-in slide-in-from-bottom-2">
              <div className="w-full">
                <h3 className="text-[10px] md:text-xs font-black uppercase text-gray-400 mb-3 tracking-widest">Biyografi</h3>
                <p className="italic text-gray-500 leading-relaxed w-full font-serif text-base md:text-lg whitespace-pre-wrap">
                  {author.bio || "Biyografi henüz eklenmemiş."}
                </p>
              </div>

              {author.instagram && (
                <div className="w-full pt-6 border-t dark:border-white/10">
                  <h3 className="text-[10px] md:text-xs font-black uppercase text-gray-400 mb-3 tracking-widest">Instagram</h3>
                  <a
                    href={`https://instagram.com/${author.instagram.replace('@', '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 md:px-6 py-2 md:py-3 bg-gradient-to-br from-purple-600 via-pink-600 to-orange-500 text-white rounded-xl md:rounded-2xl text-xs md:text-sm font-bold hover:scale-105 transition-transform"
                  >
                    <span>📷</span>
                    <span>@{author.instagram.replace('@', '')}</span>
                  </a>
                </div>
              )}
            </div>
          ) : activeTab === 'alıntılar' ? (
            <ProfileQuotes profile={author} user={currentUser} adminEmails={adminEmails} />
          ) : activeTab === 'panolar' ? (
            <div className="space-y-4 md:space-y-6">

              {/* PANO EKLEME (Sadece Sahibi) */}
              {isOwner && (
                <div className="mb-8 md:mb-10">
                  {!showAddPano ? (
                    <button
                      onClick={() => setShowAddPano(true)}
                      className="w-full p-6 md:p-8 bg-red-600/5 dark:bg-red-600/10 border-2 border-dashed border-red-600/20 rounded-3xl md:rounded-[2.5rem] flex flex-col md:flex-row items-center justify-center gap-3 md:gap-4 hover:bg-red-600/10 transition-all group"
                    >
                      <span className="w-10 h-10 md:w-12 md:h-12 rounded-xl md:rounded-2xl bg-red-600 text-white flex items-center justify-center text-xl md:text-2xl font-black shadow-lg shadow-red-600/30 group-hover:scale-110 transition-transform">+</span>
                      <span className="text-[10px] md:text-xs font-black uppercase tracking-[0.2em] text-red-600">Yeni Pano Paylaş</span>
                    </button>
                  ) : (
                    <div className="bg-white dark:bg-white/5 p-6 md:p-8 rounded-3xl md:rounded-[3rem] border-2 border-red-600 shadow-2xl animate-in zoom-in-95">
                      <h3 className="text-[10px] md:text-xs font-black uppercase tracking-widest text-red-600 mb-4 md:mb-6 pl-2">Yeni Pano Oluştur</h3>
                      <form onSubmit={handleAddPano} className="space-y-3 md:space-y-4">
                        <input value={newPanoTitle} onChange={e => setNewPanoTitle(e.target.value)} placeholder="Pano Başlığı..." className="w-full p-3 md:p-4 bg-gray-50 dark:bg-black border dark:border-white/10 rounded-xl md:rounded-2xl text-xs outline-none focus:border-red-600" />
                        <textarea value={newPanoContent} onChange={e => setNewPanoContent(e.target.value)} placeholder="Ne hakkında yazmak istersin..." className="w-full p-3 md:p-4 h-32 md:h-40 bg-gray-50 dark:bg-black border dark:border-white/10 rounded-xl md:rounded-2xl text-xs outline-none focus:border-red-600 resize-none" />

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
                          <select onChange={e => setSelectedBookForPano(books.find(b => b.id === parseInt(e.target.value)))} className="p-3 md:p-4 bg-gray-50 dark:bg-black border dark:border-white/10 rounded-xl md:rounded-2xl text-[10px] md:text-xs font-black uppercase outline-none focus:border-red-600">
                            <option value="">Kitap Seç *</option>
                            {books.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
                          </select>

                          {selectedBookForPano && panoChapters.length > 0 && (
                            <select onChange={e => setSelectedChapterForPano(panoChapters.find(c => c.id === parseInt(e.target.value)))} className="p-3 md:p-4 bg-gray-50 dark:bg-black border dark:border-white/10 rounded-xl md:rounded-2xl text-[10px] md:text-xs font-black uppercase outline-none focus:border-red-600">
                              <option value="">Tüm Kitap İçin (Opsiyonel)</option>
                              {panoChapters.map(c => <option key={c.id} value={c.id}>Bölüm {c.order_no}: {c.title}</option>)}
                            </select>
                          )}
                        </div>

                        <div className="flex gap-2 md:gap-3 pt-2 md:pt-4">
                          <button type="button" onClick={() => setShowAddPano(false)} className="flex-1 py-3 md:py-4 bg-gray-100 dark:bg-white/5 rounded-xl md:rounded-2xl text-[9px] md:text-xs font-black uppercase">İptal</button>
                          <button type="submit" disabled={isSubmitting} className="flex-[2] py-3 md:py-4 bg-red-600 text-white rounded-xl md:rounded-2xl text-[9px] md:text-xs font-black uppercase shadow-lg shadow-red-600/30">{isSubmitting ? 'Paylaşılıyor...' : 'Paylaş 🚀'}</button>
                        </div>
                      </form>
                    </div>
                  )}
                </div>
              )}

              {panos.length === 0 ? <p className="text-center py-16 md:py-20 text-gray-500 italic uppercase text-[9px] md:text-[10px] tracking-widest">Henüz pano yok.</p> : panos.map(pano => (
                <div
                  key={pano.id}
                  onClick={() => setSelectedPano(pano)}
                  className="bg-white dark:bg-white/5 p-4 md:p-6 rounded-xl md:rounded-[2rem] border dark:border-white/10 flex gap-4 md:gap-6 relative group hover:border-red-600/30 transition-all cursor-pointer"
                >
                  <div className={`flex w-16 h-24 md:w-20 md:h-28 shrink-0 items-center justify-center rounded-lg md:rounded-xl overflow-hidden bg-gray-200 dark:bg-white/10 ${pano.image_url ? 'p-1' : ''}`}>
                    {(pano.image_url || pano.books?.cover_url) && (
                      <BookCoverImage
                        src={pano.image_url || pano.books.cover_url}
                        className={pano.image_url ? 'h-auto max-h-full w-auto max-w-full object-contain' : 'w-full h-full object-cover'}
                        objectFit={pano.image_url ? 'contain' : 'cover'}
                        alt={pano.books?.title || pano.title || 'Pano görseli'}
                      />
                    )}
                  </div>
                  <div className="flex-1">
                    <h3 className="text-base md:text-xl font-black dark:text-white mb-1 md:mb-2 line-clamp-1 uppercase tracking-tighter group-hover:text-red-600 transition-colors">{pano.title}</h3>
                    <p className="text-[9px] md:text-[10px] text-red-600 font-bold uppercase mb-2 tracking-widest">
                      {pano.books?.title ? `📖 ${pano.books.title}` : pano.poll_question ? '📊 ANKET' : 'PANO GÖRSELİ'} {pano.chapter_id && '• ' + (pano.chapters?.title || 'Bölüm')}
                    </p>
                    <p className="text-xs md:text-sm text-gray-500 dark:text-gray-400 line-clamp-2 leading-relaxed">{pano.content}</p>

                    <div className="inline-flex items-center gap-2 text-[8px] md:text-[9px] font-black uppercase bg-black dark:bg-white text-white dark:text-black px-4 md:px-6 py-2 md:py-3 rounded-full tracking-tighter mt-3 md:mt-4">
                      Detayları Gör →
                    </div>
                  </div>

                  {/* Sil Butonu (Admin veya Sahip) */}
                  {(isAdmin || isOwner) && (
                    <button
                      onClick={(e) => handleDeletePanoManual(pano.id, e)}
                      className="absolute top-4 right-4 md:top-6 md:right-6 px-3 md:px-4 py-1 md:py-1.5 bg-red-600 text-white rounded-full text-[8px] md:text-[9px] font-black uppercase opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      SİL
                    </button>
                  )}
                </div>
              ))}
            </div>

          ) : activeTab === 'kupalar' ? (

            <div className="animate-in fade-in">
              {trophies.length === 0 ? (
                <div className="text-center py-20 opacity-50">
                  <div className="text-6xl mb-4">🏆</div>
                  <p className="font-black uppercase text-sm">
                    Henüz kazanılmış kupa yok
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                  {trophies.map(t => (
                    <Link
                      key={t.id}
                      href={`/etkinlikler/${t.event?.id}`}
                      className="group relative overflow-hidden rounded-3xl p-6 border bg-gradient-to-br from-yellow-400/10 via-amber-500/10 to-orange-600/10 hover:scale-[1.02] transition-all"
                    >
                      {/* Glow */}
                      <div className="absolute inset-0 bg-gradient-to-br from-yellow-400/20 to-orange-600/20 opacity-0 group-hover:opacity-100 transition-opacity" />

                      <div className="relative z-10 flex gap-5 items-center">
                        <div className="text-5xl">{t.placement === 2 ? '🥈' : t.placement === 3 ? '🥉' : '🏆'}</div>

                        <div className="flex-1 min-w-0">
                          <p className="text-[10px] font-black uppercase opacity-50 mb-1 tracking-widest">
                            {t.placement === 2 ? 'Etkinlik İkincisi' : t.placement === 3 ? 'Etkinlik Üçüncüsü' : 'Etkinlik Şampiyonu'}
                          </p>

                          <h3 className="font-black text-lg uppercase tracking-tight line-clamp-2">
                            {t.event?.title || 'Etkinlik'}
                          </h3>

                          {t.event?.end_date && (
                            <p className="text-xs opacity-50 mt-1">
                              {new Date(t.event.end_date).toLocaleDateString('tr-TR')}
                            </p>
                          )}
                        </div>

                        <div className="text-sm font-black text-yellow-600">
                          Gör →
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>

          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 md:gap-6">
              {books.map(k => (
                <Link key={k.id} href={`/kitap/${k.id}`} className="group flex flex-col">
                  <div className="aspect-[2/3] rounded-xl md:rounded-[2rem] overflow-hidden border dark:border-white/5 mb-2 md:mb-3 shadow-md group-hover:-translate-y-1 transition-all duration-500 relative">
                    <BookCoverImage src={k.cover_url} alt={k.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" />
                  </div>

                  <h3 className="text-[9px] md:text-[10px] font-black text-center uppercase truncate italic dark:text-white group-hover:text-red-600 transition-colors">{k.title}</h3>

                  {/* ✅ YENİ: TAMAMLANDI ROZETİ */}
                  {k.is_completed && (
                    <div className="flex justify-center mt-1">
                      <span className="text-[7px] md:text-[8px] font-black text-green-600 bg-green-100 dark:bg-green-900/30 px-1.5 md:px-2 py-0.5 rounded-md uppercase tracking-wide">
                        ✅ TAMAMLANDI
                      </span>
                    </div>
                  )}

                  {/* ✅ YENİ: İSTATİSTİK ŞERİDİ */}
                  <div className="flex items-center justify-center gap-1.5 md:gap-2 mt-1 md:mt-1.5 text-[7px] md:text-[8px] font-black text-gray-400">
                    <span className="flex items-center gap-0.5">👁️ {formatNumber(k.totalViews)}</span>
                    <span className="flex items-center gap-0.5">❤️ {formatNumber(k.totalVotes)}</span>
                    <span className="flex items-center gap-0.5">💬 {formatNumber(k.totalComments)}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* TAKİPÇİ MODALI */}
      {modalType && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200" onClick={() => setModalType(null)}>
          <div className="bg-white dark:bg-[#0f0f0f] w-full max-w-md rounded-2xl md:rounded-[2.5rem] border dark:border-white/10 shadow-2xl overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="p-4 md:p-6 border-b dark:border-white/5 flex justify-between items-center bg-gray-50 dark:bg-white/5">
              <span className="text-[9px] md:text-[10px] font-black uppercase opacity-40 tracking-widest">{modalType === 'followers' ? 'Takipçiler' : 'Takip Edilenler'}</span>
              <button onClick={() => setModalType(null)} className="text-[9px] md:text-[10px] font-black text-red-600 uppercase">Kapat</button>
            </div>
            <div className="max-h-[400px] overflow-y-auto p-3 md:p-4 space-y-2 md:space-y-3 no-scrollbar">
              {(modalType === 'followers' ? followersWithProfiles : followingWithProfiles).length === 0 ? (
                <p className="text-center py-8 md:py-10 text-[9px] md:text-[10px] text-gray-500 italic uppercase">Henüz kimse yok.</p>
              ) : (
                (modalType === 'followers' ? followersWithProfiles : followingWithProfiles).map((p, i) => {
                  return (
                    <Link
                      key={i}
                      href={`/yazar/${p.username}`}
                      onClick={() => setModalType(null)}
                      className="flex items-center justify-between p-2.5 md:p-3 rounded-xl md:rounded-2xl bg-gray-50 dark:bg-white/5 border dark:border-white/5 transition-all hover:border-red-600/30"
                    >
                      <div className="flex items-center gap-2 md:gap-3">
                        <div className="relative w-8 h-8 md:w-9 md:h-9 rounded-full bg-red-600/10 overflow-hidden flex items-center justify-center font-black text-red-600 text-[10px] md:text-xs">
                          {p.avatar_url ? (
                            <Image
                              src={p.avatar_url}
                              alt={p.username || 'Profil'}
                              width={80}
                              height={80}
                              unoptimized
                              className="object-cover w-full h-full"
                            />
                          ) : (
                            (p.username || 'U')[0].toUpperCase()
                          )}
                        </div>
                        <div>
                          <Username
                            username={p.username}
                            isAdmin={p.is_admin}
                            isPremium={p.role === 'premium'}
                            className="text-[10px] md:text-xs font-bold"
                          />
                          {p.full_name && (
                            <p className="text-[8px] md:text-[9px] text-gray-400">
                              {p.full_name}
                            </p>
                          )}
                        </div>
                      </div>
                    </Link>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
