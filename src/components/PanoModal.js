'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import Link from 'next/link';
import toast from 'react-hot-toast';
import Username from '@/components/Username';
import { createPanoVoteNotification, createPanoCommentNotification } from '@/lib/notifications';
import Image from 'next/image';

import BookCoverImage from '@/components/BookCoverImage';
import CommentLikeButton from '@/components/CommentLikeButton';
import HiddenByBlock from '@/components/HiddenByBlock';
import { friendlyModerationError, reportContent, useBlocks } from '@/lib/blocks';

// Bu yorum sadece commit için eklendi; çalışma mantığı değişmedi.
export default function PanoModal({ 
  selectedPano, 
  onClose, 
  user, 
  adminEmails = [],
  isAdmin = false,
  isOwner = false,
  onDelete = null 
}) {
  const { isHidden, hiddenKind, isBlocked, blockUser } = useBlocks();
  const [panoLikes, setPanoLikes] = useState(0);
  const [hasLiked, setHasLiked] = useState(false);
  const [panoComments, setPanoComments] = useState([]);
  const [commentLikes, setCommentLikes] = useState({});
  const [pendingLikeIds, setPendingLikeIds] = useState(() => new Set());
  const [newComment, setNewComment] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [replyToUsername, setReplyToUsername] = useState(null);
  const [isCommentSending, setIsCommentSending] = useState(false);
  const [chapterTitle, setChapterTitle] = useState(null);
  const [pollOptions, setPollOptions] = useState([]);
  const [pollLoading, setPollLoading] = useState(false);
  const [votingOptionId, setVotingOptionId] = useState(null);
  const [pollVoters, setPollVoters] = useState([]);
  const [showPollVoters, setShowPollVoters] = useState(false);
  const commentSubmitLockRef = useRef(false);
  
  // Pano sahibinin güncel profilini tutacak state
  const [panoOwnerProfile, setPanoOwnerProfile] = useState(null);

  const fetchPanoCommentLikes = useCallback(async (commentRows) => {
    const commentIds = (commentRows || [])
      .map(comment => String(comment.id))
      .filter(Boolean);

    if (commentIds.length === 0) {
      setCommentLikes({});
      return;
    }

    const emptyLikes = Object.fromEntries(
      commentIds.map(commentId => [
        commentId,
        { count: 0, liked: false },
      ])
    );

    const { data, error } = await supabase.rpc(
      'get_pano_comment_like_summaries',
      { p_comment_ids: commentIds }
    );

    if (error) {
      setCommentLikes(emptyLikes);
      return;
    }

    const nextLikes = { ...emptyLikes };
    (data || []).forEach(item => {
      nextLikes[String(item.comment_id)] = {
        count: Number(item.like_count || 0),
        liked: Boolean(item.liked_by_me),
      };
    });
    setCommentLikes(nextLikes);
  }, []);

  // --- 1. VERİLERİ YÜKLE (OPTİMİZE EDİLDİ) ---
// --- 1. VERİLERİ YÜKLE (OPTİMİZE EDİLDİ) ---
  useEffect(() => {
    if (!selectedPano) return;

    async function fetchOwnerProfile() {
      let ownerQuery = supabase.from('profiles').select('username, avatar_url, email,role');
      if (selectedPano.user_id) {
        ownerQuery = ownerQuery.eq('id', selectedPano.user_id);
      } else {
        ownerQuery = ownerQuery.eq('email', selectedPano.user_email);
      }
      const { data } = await ownerQuery.maybeSingle();
      if (data) setPanoOwnerProfile(data);
    }

    const resetTimer = window.setTimeout(() => {
      setPanoLikes(0);
      setHasLiked(false);
      setPanoComments([]);
      setCommentLikes({});
      setPendingLikeIds(new Set());
      setChapterTitle(null);
      setPollOptions([]);
      setPollLoading(Boolean(selectedPano.poll_question));
      setVotingOptionId(null);
      setPollVoters([]);
      setShowPollVoters(false);
      setReplyTo(null);
      setReplyToUsername(null);
      setIsCommentSending(false);
      commentSubmitLockRef.current = false;

      if (selectedPano.profiles) {
        setPanoOwnerProfile(selectedPano.profiles);
      }
    }, 0);

    // 🚀 1. OPTİMİZASYON: Profil verisini tekrar çekme! 
    // Carousel'den zaten 'profiles' objesi dolu geliyor. Direkt onu kullan.
    if (!selectedPano.profiles) {
      // Çok nadir durumda (mesela direkt linkten geldiyse) çekelim
      fetchOwnerProfile(); 
    }

    // 🚀 2. OPTİMİZASYON: Her şeyi aynı anda (Paralel) çek
    async function loadPanoData() {
      const promises = [];

      // A) Bölüm Başlığı (Eğer varsa)
      if (selectedPano.chapter_id) {
        promises.push(
          supabase.from('chapters').select('title').eq('id', selectedPano.chapter_id).single()
            .then(({ data }) => ({ type: 'chapter', data }))
        );
      }

      // B) Beğeni Sayısı
      promises.push(
        supabase.from('pano_votes').select('*', { count: 'exact', head: true }).eq('pano_id', selectedPano.id)
          .then(({ count }) => ({ type: 'likes', count }))
      );

      // C) Kullanıcı Beğenmiş mi?
      if (user) {
        promises.push(
          supabase.from('pano_votes').select('id').eq('pano_id', selectedPano.id).eq('user_email', user.email).maybeSingle()
            .then(({ data }) => ({ type: 'hasLiked', data }))
        );
      }

      // D) Yorumlar
      promises.push(
        supabase
          .from('pano_comments')
          .select(`*, profiles:user_id ( username, avatar_url ,role)`)
          .eq('pano_id', selectedPano.id)
          .order('created_at', { ascending: true })
          .then(({ data }) => ({ type: 'comments', data }))
      );

      // E) Anket sonuclari. RPC yalnizca sayilari ve kullanicinin kendi oyunu acar.
      if (selectedPano.poll_question) {
        promises.push(
          supabase.rpc('get_pano_poll', { p_pano_id: selectedPano.id })
            .then(({ data, error }) => ({ type: 'poll', data, error }))
        );
      }

      // HEPSİNİ BEKLE VE DAĞIT
      const results = await Promise.all(promises);

      results.forEach(res => {
        if (res.type === 'chapter' && res.data) setChapterTitle(res.data.title);
        if (res.type === 'likes') setPanoLikes(res.count || 0);
        if (res.type === 'hasLiked') setHasLiked(!!res.data);
        if (res.type === 'comments') {
          const loadedComments = res.data || [];
          setPanoComments(loadedComments);
          fetchPanoCommentLikes(loadedComments);
        }
        if (res.type === 'poll') {
          setPollLoading(false);
          if (!res.error) setPollOptions(res.data || []);
        }
      });
    }

    loadPanoData();

    // 🔥 REAL-TIME: Bölüm adı değiştiğinde otomatik güncelle
    let chapterSubscription = null;
    
    if (selectedPano.chapter_id) {
      chapterSubscription = supabase
        .channel(`chapter-${selectedPano.chapter_id}`)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'chapters',
            filter: `id=eq.${selectedPano.chapter_id}`
          },
          (payload) => {
            if (payload.new.title) {
              setChapterTitle(payload.new.title);
            }
          }
        )
        .subscribe();
    }

    // Cleanup
    return () => {
      window.clearTimeout(resetTimer);
      if (chapterSubscription) {
        supabase.removeChannel(chapterSubscription);
      }
    };
  }, [fetchPanoCommentLikes, selectedPano, user]);

  // --- 2. FONKSİYONLAR ---
  async function handleLike() {
    if (!user) return toast.error('Giriş yapmalısın!');
    
    // Optimistik Update (Kullanıcıya anında tepki ver)
    const originalHasLiked = hasLiked;
    const originalLikes = panoLikes;
    
    setHasLiked(!hasLiked);
    setPanoLikes(prev => hasLiked ? prev - 1 : prev + 1);

    if (originalHasLiked) {
      const { error } = await supabase.from('pano_votes').delete().eq('pano_id', selectedPano.id).eq('user_email', user.email);
      if (error) { // Hata olursa geri al
         setHasLiked(true);
         setPanoLikes(originalLikes);
      }
    } else {
      const { data: insertedVote, error } = await supabase
        .from('pano_votes')
        .insert({ pano_id: selectedPano.id, user_email: user.email })
        .select('id')
        .single();

      if (error) { // Hata olursa geri al
         setHasLiked(false);
         setPanoLikes(originalLikes);
      } else if (insertedVote?.id) {
         await createPanoVoteNotification(insertedVote.id);
      }
    }
  }

  async function handlePollVote(optionId) {
    if (!user) return toast.error('Oy vermek için giriş yapmalısın!');
    if (votingOptionId) return;

    setVotingOptionId(optionId);
    const { data, error } = await supabase.rpc('toggle_pano_poll_vote', {
      p_option_id: optionId,
    });

    if (error) {
      console.error('Pano poll vote error:', error);
      const message = error?.message || 'Oyun kaydedilemedi.';
      toast.error(message);
    } else {
      setPollOptions(data || []);
      if (showPollVoters && (isAdmin || isOwner)) {
        await loadPollVoters();
      }
    }
    setVotingOptionId(null);
  }

  async function loadPollVoters() {
    if (!selectedPano || (!isAdmin && !isOwner)) return;
    const { data, error } = await supabase.rpc('get_pano_poll_voters', {
      p_pano_id: selectedPano.id,
    });

    if (error) {
      console.error('Pano poll voters error:', error);
      toast.error('Oy verenler yüklenemedi.');
      return;
    }

    setPollVoters(data || []);
  }

  async function handleTogglePollVoters() {
    const nextValue = !showPollVoters;
    setShowPollVoters(nextValue);
    if (nextValue) await loadPollVoters();
  }

  async function handleComment() {
    if (!user) return toast.error('Giriş yapmalısın!');
    const content = newComment.trim();
    if (!content || commentSubmitLockRef.current) return;

    const targetReplyTo = replyTo;
    const targetReplyToUsername = replyToUsername;
    commentSubmitLockRef.current = true;
    setIsCommentSending(true);
    setNewComment('');
    setReplyTo(null);
    setReplyToUsername(null);

    try {
      const { data: profile } = await supabase.from('profiles').select('username').eq('id', user.id).maybeSingle();
      const username = profile?.username || user.user_metadata?.username || user.email.split('@')[0];
      
      const { data: insertedComment, error } = await supabase
        .from('pano_comments')
        .insert({
          pano_id: selectedPano.id,
          parent_id: targetReplyTo,
          user_email: user.email,
          user_id: user.id,
          username: username,
          content
        })
        .select(`*, profiles:user_id ( username, avatar_url,role )`)
        .single();

      if (error) {
        setNewComment(content);
        setReplyTo(targetReplyTo);
        setReplyToUsername(targetReplyToUsername);
        toast.error(friendlyModerationError(error, 'Hata oluştu!'));
        return;
      }

      setPanoComments(prev => {
        if (prev.some(comment => String(comment.id) === String(insertedComment.id))) return prev;
        return [...prev, insertedComment].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
      });
      setCommentLikes(prev => ({
        ...prev,
        [String(insertedComment.id)]: { count: 0, liked: false },
      }));

      if (insertedComment?.id) {
        createPanoCommentNotification(insertedComment.id).catch((notificationError) => {
          console.error('Pano comment notification error:', notificationError);
        });
      }

    } finally {
      commentSubmitLockRef.current = false;
      setIsCommentSending(false);
    }
  }

  async function handleReportComment(commentId, content) {
    if (!user) return toast.error('Giriş yapmalısın!');
    const reason = prompt("Şikayet sebebiniz nedir?");
    if (!reason || !reason.trim()) return;
    
    const { error } = await supabase.from('reports').insert({
      reporter_id: user.id,
      target_type: 'pano_comment',
      target_id: commentId,
      reason: reason.trim(),
      content_snapshot: content,
      status: 'pending'
    });
    
    if (!error) {
      toast.success("Yorum raporlandı.");
    } else {
      console.error('Report error:', error);
      toast.error("Hata oluştu: " + error.message);
    }
  }

  async function handleDeleteComment(commentId) {
    if (!confirm('Silmek istiyor musun?')) return;
    const { error } = await supabase.from('pano_comments').delete().eq('id', commentId);
    if (!error) {
      setPanoComments(prev => prev.filter(c => c.id !== commentId));
      setCommentLikes(prev => {
        const next = { ...prev };
        delete next[String(commentId)];
        return next;
      });
    }
  }

  async function handlePanoCommentLike(comment) {
    if (!user) return toast.error('Giriş yapmalısın!');
    if (String(user.id) === String(comment.user_id)) return;

    const commentId = String(comment.id);
    if (pendingLikeIds.has(commentId)) return;

    const previous = commentLikes[commentId] || { count: 0, liked: false };
    const optimistic = {
      count: Math.max(0, previous.count + (previous.liked ? -1 : 1)),
      liked: !previous.liked,
    };

    setPendingLikeIds(prev => new Set(prev).add(commentId));
    setCommentLikes(prev => ({ ...prev, [commentId]: optimistic }));

    const { data, error } = await supabase.rpc('toggle_pano_comment_like', {
      p_comment_id: commentId,
    });

    if (error) {
      console.error('Pano comment like error:', error);
      setCommentLikes(prev => ({ ...prev, [commentId]: previous }));
      toast.error('Beğeni kaydedilemedi.');
    } else {
      setCommentLikes(prev => ({
        ...prev,
        [commentId]: {
          count: Number(data?.like_count ?? optimistic.count),
          liked: Boolean(data?.liked_by_me ?? optimistic.liked),
        },
      }));
    }

    setPendingLikeIds(prev => {
      const next = new Set(prev);
      next.delete(commentId);
      return next;
    });
  }

  async function handleDeletePano(e) {
    if (e) e.stopPropagation();
    if (!window.confirm('Panoyu silmek istiyor musun?')) return;
    const { error } = await supabase.from('panolar').delete().eq('id', selectedPano.id);
    if (!error) {
      if (onDelete) onDelete(selectedPano.id);
      onClose();
    }
  }

  function getThreadReplies(rootCommentId) {
    const threadReplies = [];
    const visitedIds = new Set([String(rootCommentId)]);

    function appendReplies(parentCommentId) {
      panoComments
        .filter(comment => String(comment.parent_id) === String(parentCommentId))
        .forEach(comment => {
          const commentId = String(comment.id);

          if (visitedIds.has(commentId)) return;

          visitedIds.add(commentId);
          threadReplies.push(comment);
          appendReplies(comment.id);
        });
    }

    appendReplies(rootCommentId);
    return threadReplies;
  }

  async function handleTogglePin() {
    const newStatus = !selectedPano.is_pinned;
    
    const { error } = await supabase
      .from('panolar')
      .update({ is_pinned: newStatus })
      .eq('id', selectedPano.id);
      
    if (!error) {
      setTimeout(() => window.location.reload(), 800); // 0.8 saniye sonra yenile
    } else {
      toast.error('Hata oluştu!');
    }
  }

  const CommentItem = ({ comment, isReply = false }) => {
    const commentAuthorName = comment.profiles?.username || comment.username;
    const isOwnComment = user && (comment.user_id === user.id || comment.user_email === user.email);
    if (!isOwnComment && isHidden(comment.user_id, commentAuthorName)) {
      return (
        <div className={isReply ? 'ml-11' : ''}>
          <HiddenByBlock kind={hiddenKind(comment.user_id, commentAuthorName)} compact>
            <CommentItemBody comment={comment} isReply={isReply} />
          </HiddenByBlock>
        </div>
      );
    }
    return <CommentItemBody comment={comment} isReply={isReply} />;
  };

  const CommentItemBody = ({ comment, isReply = false }) => {
    const canDelete = isAdmin || isOwner || (user && user.email === comment.user_email);
    
    const displayAvatar = comment.profiles?.avatar_url;
    const displayUsername = comment.profiles?.username || comment.username;
    
    const profileLink = user && comment.user_email === user.email 
      ? '/profil' 
      : `/yazar/${displayUsername}`;

    return (
      <div className={`flex gap-3 ${isReply ? 'ml-11' : ''}`}>
        <Link href={profileLink}>
         <div className={`relative ${isReply ? 'w-6 h-6' : 'w-8 h-8'} shrink-0 rounded-full overflow-hidden bg-gray-200`}>
            <Image 
              src={displayAvatar || '/avatar-placeholder.png'} 
              alt="User"
              fill
              unoptimized
              sizes="32px"
              className="object-cover"
            />
          </div>
        </Link>
        <div className="flex-1 group">
          <div className="flex items-center gap-2">
            <Link 
              href={profileLink}
              className="text-[10px] md:text-xs font-black hover:text-red-600 transition-colors"
            >
             <Username 
  username={displayUsername} 
  isAdmin={adminEmails.includes(comment.user_email)} 
  isPremium={comment.profiles?.role === 'premium'} // 👈 YENİ EKLENEN
/>
            </Link>
           {user && (
              <div className="opacity-0 group-hover:opacity-100 transition-opacity flex gap-2">
                {canDelete ? (
                  <button onClick={() => handleDeleteComment(comment.id)} className="text-[9px] text-red-600 hover:underline font-bold uppercase">SİL</button>
                ) : (
                  <button onClick={() => handleReportComment(comment.id, comment.content)} className="text-[9px] text-gray-400 hover:text-red-600 font-bold uppercase">RAPOR</button>
                )}
                {comment.user_id && user && comment.user_id !== user.id && !adminEmails.includes(comment.user_email) && !isBlocked(comment.user_id) && (
                  <button
                    onClick={() => {
                      if (confirm(`@${displayUsername} engellensin mi?`)) blockUser({ id: comment.user_id, username: displayUsername });
                    }}
                    className="text-[9px] text-gray-400 hover:text-red-600 font-bold uppercase"
                  >
                    ENGELLE
                  </button>
                )}
              </div>
            )}
          </div>
          <p className="text-xs md:text-sm text-gray-600 dark:text-gray-300 mt-0.5">
            {comment.content.split(' ').map((word, i) => {
              if (word.startsWith('@')) {
                const username = word.substring(1);
                return (
                  <Link 
                    key={i} 
                    href={`/yazar/${username}`}
                    className="text-blue-600 hover:underline font-bold"
                  >
                    {word}
                  </Link>
                );
              }
              return <span key={i}>{word} </span>;
            })}
          </p>
          <div className="mt-1 flex items-center gap-1">
            <CommentLikeButton
              count={commentLikes[String(comment.id)]?.count || 0}
              liked={Boolean(commentLikes[String(comment.id)]?.liked)}
              pending={pendingLikeIds.has(String(comment.id))}
              disabled={Boolean(user && String(user.id) === String(comment.user_id))}
              compact={isReply}
              onClick={() => handlePanoCommentLike(comment)}
            />
            {user && (
              <button
                onClick={() => {
                  // Bildirim doğrudan yanıtlanan yorumun sahibine gitmeli.
                  setReplyTo(comment.id);
                  setReplyToUsername(displayUsername);
                  setNewComment(`@${displayUsername}  `);
                }}
                className="min-h-7 rounded-full px-1.5 text-[9px] font-bold uppercase text-gray-400 transition-colors hover:text-red-600"
              >
                Yanıtla
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  if (!selectedPano) return null;

  // Pano sahibi bilgileri (Öncelik: State > Props > Pano İçeriği)
  const ownerProfile = panoOwnerProfile || selectedPano.profiles;
  const ownerUsername = ownerProfile?.username || selectedPano.username;
  const ownerAvatar = ownerProfile?.avatar_url;
  const ownerEmail = ownerProfile?.email || selectedPano.user_email;
  
  const ownerProfileLink = user && ownerEmail === user.email 
    ? '/profil' 
    : `/yazar/${ownerUsername}`;

  const panoVisualUrl = selectedPano.image_url || selectedPano.books?.cover_url;
  const panoVisualAlt = selectedPano.image_url ? selectedPano.title : (selectedPano.books?.title || 'Pano görseli');
  const hasLinkedBook = Boolean(selectedPano.book_id);
  const buttonLink = hasLinkedBook && selectedPano.chapter_id 
    ? `/kitap/${selectedPano.book_id}/bolum/${selectedPano.chapter_id}`
    : hasLinkedBook ? `/kitap/${selectedPano.book_id}` : null;
  
  const buttonText = selectedPano.chapter_id && chapterTitle
    ? `"${chapterTitle}" BÖLÜMÜNE GİT →`
    : 'KİTABA GİT →';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/95 backdrop-blur-xl animate-in fade-in duration-500" onClick={onClose}>
      <div className="bg-white dark:bg-[#080808] w-full max-w-5xl h-[85vh] md:h-[90vh] rounded-[3rem] overflow-hidden shadow-2xl border border-gray-100 dark:border-white/5 relative flex flex-col md:flex-row" onClick={(e) => e.stopPropagation()}>
        <button onClick={onClose} className="absolute top-8 right-8 z-30 w-12 h-12 bg-white/10 hover:bg-red-600 text-white rounded-full flex items-center justify-center transition-all backdrop-blur-md text-xl">✕</button>

        {/* SOL TARAF: GÖRSEL */}
        {panoVisualUrl && (
          <div className="shrink-0 hidden md:flex items-center justify-center p-8 bg-gray-50 dark:bg-black/40 md:w-1/2 h-full">
            <BookCoverImage
              src={panoVisualUrl}
              alt={panoVisualAlt}
              className="shadow-[0_20px_60px_rgba(0,0,0,0.5)] object-contain rounded-2xl max-h-full w-auto h-auto max-w-full"
              objectFit="contain"
            />
          </div>
        )}

        {/* SAĞ TARAF */}
        <div className="flex-1 flex flex-col h-full overflow-hidden bg-white dark:bg-[#080808]">
          
          <div className="flex-1 overflow-y-auto p-8 md:p-12">
           {panoVisualUrl && (
               <div className="md:hidden mb-6 rounded-2xl overflow-hidden border dark:border-white/5 shadow-xl bg-gray-50 dark:bg-black/40 p-4 flex items-center justify-center">
                <BookCoverImage
                  src={panoVisualUrl}
                  alt={panoVisualAlt}
                  className="h-auto max-h-[70vh] w-auto max-w-full rounded-xl object-contain shadow-[0_20px_60px_rgba(0,0,0,0.5)]"
                  objectFit="contain"
                />
              </div>
            )}

            <div className="mb-8">
              <span className="text-xs font-black text-red-600 tracking-[0.3em] uppercase mb-4 block">
                {selectedPano.books?.title ? `📖 ${selectedPano.books.title}` : selectedPano.poll_question ? '📊 ANKET' : 'PANO GÖRSELİ'}
              </span>
              <h2 className="text-3xl md:text-4xl font-black mb-4 dark:text-white leading-tight">{selectedPano.title}</h2>
              <p className="text-base md:text-lg text-gray-500 dark:text-gray-400 whitespace-pre-wrap">{selectedPano.content}</p>

              {selectedPano.poll_question && (
                <div className="mt-6 rounded-3xl border border-purple-200 bg-purple-50/70 p-5 dark:border-purple-900/40 dark:bg-purple-900/10">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-[0.2em] text-purple-600">Anket</p>
                      <h3 className="mt-1 text-base font-black dark:text-white">{selectedPano.poll_question}</h3>
                      <p className="mt-1 text-[11px] text-gray-500">
                        {selectedPano.poll_allows_multiple ? 'Birden fazla seçenek seçilebilir.' : 'Yalnızca bir seçenek seçilebilir.'}
                      </p>
                    </div>
                    {(isAdmin || isOwner) && (
                      <button
                        type="button"
                        onClick={handleTogglePollVoters}
                        className="shrink-0 rounded-xl bg-purple-600 px-3 py-2 text-[9px] font-black uppercase text-white"
                      >
                        {showPollVoters ? 'Gizle' : 'Oy Verenler'}
                      </button>
                    )}
                  </div>

                  <div className="mt-4 space-y-2">
                    {pollLoading ? (
                      <p className="py-4 text-center text-xs text-gray-400">Anket yükleniyor...</p>
                    ) : pollOptions.map(option => {
                      const totalVoters = Number(option.total_voters || 0);
                      const voteCount = Number(option.vote_count || 0);
                      const percentage = totalVoters > 0 ? Math.round((voteCount / totalVoters) * 100) : 0;
                      const optionVoters = pollVoters.filter(voter => String(voter.option_id) === String(option.option_id));

                      return (
                        <div key={option.option_id}>
                          <button
                            type="button"
                            onClick={() => handlePollVote(option.option_id)}
                            disabled={Boolean(votingOptionId)}
                            className={`relative w-full overflow-hidden rounded-2xl border p-3 text-left transition-colors disabled:cursor-wait ${
                              option.selected_by_me
                                ? 'border-purple-600 bg-purple-100 dark:bg-purple-900/30'
                                : 'border-gray-200 bg-white hover:border-purple-400 dark:border-white/10 dark:bg-black/30'
                            }`}
                          >
                            <span
                              className="absolute inset-y-0 left-0 bg-purple-200/60 transition-all dark:bg-purple-700/20"
                              style={{ width: `${Math.min(100, percentage)}%` }}
                            />
                            <span className="relative flex items-center justify-between gap-3">
                              <span className="flex items-center gap-2 text-sm font-bold dark:text-white">
                                <span className={`flex h-5 w-5 items-center justify-center border-2 border-purple-500 text-[10px] ${selectedPano.poll_allows_multiple ? 'rounded-md' : 'rounded-full'}`}>
                                  {option.selected_by_me ? '✓' : ''}
                                </span>
                                {option.label}
                              </span>
                              <span className="text-xs font-black text-purple-700 dark:text-purple-300">%{percentage}</span>
                            </span>
                          </button>

                          {showPollVoters && (isAdmin || isOwner) && optionVoters.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1 px-2">
                              {optionVoters.map(voter => (
                                <Link
                                  key={`${option.option_id}-${voter.user_id}`}
                                  href={`/yazar/${voter.username}`}
                                  className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1 text-[10px] font-bold shadow-sm dark:bg-white/10"
                                >
                                  {voter.avatar_url && (
                                    <Image
                                      src={voter.avatar_url}
                                      alt=""
                                      width={16}
                                      height={16}
                                      unoptimized
                                      className="h-4 w-4 rounded-full object-cover"
                                    />
                                  )}
                                  @{voter.username}
                                </Link>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-3 flex items-center justify-between text-[10px] text-gray-500">
                    <span>{Number(pollOptions[0]?.total_voters || 0)} kişi oy verdi</span>
                    <span>Oy tercihleri yalnızca pano sahibi ve adminlere görünür.</span>
                  </div>
                </div>
              )}
              
              <div className="flex items-center gap-4 mt-6 pb-6 border-b dark:border-white/5">
                <button onClick={handleLike} className={`flex items-center gap-2 px-5 py-2 rounded-full font-black text-xs transition-all ${hasLiked ? 'bg-red-600 text-white' : 'bg-gray-100 dark:bg-white/5 text-gray-500'}`}>❤️ {panoLikes}</button>
                <span className="text-xs text-gray-400">💬 {panoComments.length} yorum</span>
              </div>
            </div>

            <div>
               <h3 className="text-xs font-black uppercase tracking-wider text-gray-400 mb-4">Yorumlar</h3>
               <div className="space-y-4 pb-4">
                 {panoComments.length === 0 ? <p className="text-gray-400 text-xs italic">İlk yorumu sen yap...</p> : 
                   panoComments.filter(c => !c.parent_id).map(comment => (
                     <div key={comment.id} className="space-y-3">
                       <CommentItem comment={comment} />
                       {getThreadReplies(comment.id).map(reply => (
                         <CommentItem key={reply.id} comment={reply} isReply={true} />
                       ))}
                     </div>
                   ))
                 }
               </div>
            </div>
          </div>

          <div className="shrink-0 p-6 md:p-8 border-t dark:border-white/5 bg-white dark:bg-[#080808] z-20">
            {user && (
              <div className="bg-gray-50 dark:bg-white/5 p-2 rounded-[2rem] border dark:border-white/5 mb-4">
                {replyTo && replyToUsername && (
                  <div className="flex items-center justify-between px-4 py-2 border-b dark:border-white/5 mb-2">
                    <p className="text-[10px] text-red-600 font-black uppercase">
                      <span className="text-gray-400">Yanıtlanıyor:</span> @{replyToUsername}
                    </p>
                    <button 
                      onClick={() => {
                        setReplyTo(null);
                        setReplyToUsername(null);
                      }} 
                      className="text-[10px] font-black text-gray-400 hover:text-red-600"
                    >
                      İPTAL
                    </button>
                  </div>
                )}
               <div className="flex gap-2">
                  <input 
                    value={newComment} 
                    onChange={e => setNewComment(e.target.value)} 
                    placeholder="Yorum yaz..." 
                    disabled={isCommentSending}
                    className="flex-1 bg-transparent px-4 py-2 text-sm outline-none dark:text-white"
                  />
                  <button
                    onClick={handleComment}
                    disabled={isCommentSending || !newComment.trim()}
                    className="px-6 py-2 bg-red-600 text-white rounded-full text-xs font-black uppercase tracking-widest hover:scale-105 transition-all disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:scale-100"
                  >
                    GÖNDER
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-3">
              <Link href={ownerProfileLink} className="flex items-center gap-3 hover:opacity-80 transition-opacity">
                 <div className="relative w-8 h-8 rounded-full bg-gray-200 overflow-hidden flex items-center justify-center">
                   {ownerAvatar ? (
                     <Image src={ownerAvatar} alt="User" fill unoptimized sizes="32px" className="object-cover" />
                   ) : (
                     <span className="text-xs font-bold">{ownerUsername?.[0] || 'U'}</span>
                   )}
                </div>
                 <div>
                    <p className="text-[10px] font-black uppercase">
  <Username 
    username={ownerUsername} 
    isAdmin={adminEmails.includes(ownerEmail)} 
    isPremium={ownerProfile?.role === 'premium'} 
  />
</p>
                    <span className="text-[9px] text-gray-400 font-bold">{new Date(selectedPano.created_at).toLocaleDateString('tr-TR')}</span>
                 </div>
              </Link>
              <div className="flex gap-2">
                 {buttonLink && (
                   <Link href={buttonLink} className="flex-1 text-center bg-red-600 hover:bg-red-700 text-white font-black text-[10px] px-4 py-3 rounded-xl uppercase tracking-wider transition-all">
                     {buttonText}
                   </Link>
                 )}
                 {/* 🔥 YENİ: Admin Başa Tutturma Butonu */}
                 {isAdmin && (
                   <button onClick={handleTogglePin} className="bg-yellow-500 hover:bg-yellow-600 text-black font-black text-[10px] px-4 py-3 rounded-xl uppercase transition-all">
                     {selectedPano.is_pinned ? '📌 KALDIR' : '📌 TUTTUR'}
                   </button>
                 )}
                 {isOwner && <Link href={`/pano-duzenle/${selectedPano.id}`} className="bg-blue-600 text-white font-black text-[10px] px-4 py-3 rounded-xl uppercase">DÜZENLE</Link>}
                 {(isAdmin || isOwner) && <button onClick={handleDeletePano} className="bg-black dark:bg-white text-white dark:text-black font-black text-[10px] px-4 py-3 rounded-xl uppercase">SİL</button>}
                 {user && !isOwner && (
                   <button
                     onClick={() => reportContent({ type: 'pano', id: selectedPano.id, snapshot: `${selectedPano.title || ''} — ${selectedPano.content || ''}` })}
                     className="bg-gray-100 dark:bg-white/5 text-gray-500 hover:text-red-600 font-black text-[10px] px-4 py-3 rounded-xl uppercase"
                   >
                     ŞİKAYET ET
                   </button>
                 )}
                 {user && !isOwner && (selectedPano.user_id || ownerProfile?.id) && !adminEmails.includes(ownerEmail) && !isBlocked(selectedPano.user_id || ownerProfile?.id) && (
                   <button
                     onClick={async () => {
                       if (!confirm(`@${ownerUsername} engellensin mi? Panolarını ve yorumlarını görmezsin.`)) return;
                       const ok = await blockUser({ id: selectedPano.user_id || ownerProfile?.id, username: ownerUsername });
                       if (ok) onClose?.();
                     }}
                     className="bg-gray-100 dark:bg-white/5 text-gray-500 hover:text-red-600 font-black text-[10px] px-4 py-3 rounded-xl uppercase"
                   >
                     ENGELLE
                   </button>
                 )}
              </div>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
//deneme yapıyoruz.
