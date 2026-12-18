import { supabase } from '@/lib/supabase';

async function postAuthenticatedNotification(url, payload) {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.access_token) return false;

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify(payload),
      });

      if (response.ok) return true;

      const result = await response.json().catch(() => null);
      console.error('[notifications] API error:', result);

      if (attempt < 3) {
        await new Promise((resolve) => window.setTimeout(resolve, attempt * 400));
      }
    }

    return false;
  } catch (error) {
    console.error('[notifications] request error:', error);
    return false;
  }
}

async function createActivityNotification(type, payload) {
  return postAuthenticatedNotification('/api/notifications/activity', {
    type,
    ...payload,
  });
}

/**
 * BÖLÜM BEĞENİ BİLDİRİMİ
 */
export async function createChapterVoteNotification(chapterId) {
  return createActivityNotification('chapter_vote', {
    chapter_id: Number(chapterId),
  });
}

/**
 * YORUM BİLDİRİMİ
 */
export async function createCommentNotification(
  _actorUsername,
  _actorEmail,
  _bookId,
  _chapterId = null,
  _paragraphId = null,
  commentId = null
) {
  // Kitap sahibinin email'i istemciye gelmez; bildirimi sunucu oluşturur.
  if (!commentId) return false;
  return postAuthenticatedNotification('/api/notifications/comment', { comment_id: commentId });
}

/**
 * YORUMA YANIT BİLDİRİMİ
 */
export async function createReplyNotification(
  _actorUsername,
  _actorEmail,
  _recipientEmail,
  _bookId = null,
  _chapterId = null,
  _panoId = null,
  _paragraphId = null,
  commentId = null
) {
  // Yanıtlanan kişinin email'i istemciye gelmez; bildirimi sunucu oluşturur.
  if (!commentId) return false;
  return postAuthenticatedNotification('/api/notifications/comment', { comment_id: commentId });
}

/**
 * PANO BEĞENİ BİLDİRİMİ
 */
export async function createPanoVoteNotification(voteId) {
  return createActivityNotification('pano_vote', {
    vote_id: voteId,
  });
}

export async function createQuoteVoteNotification(voteId) {
  return createActivityNotification('quote_vote', { vote_id: voteId });
}

/**
 * KÜTÜPHANEYE EKLEME BİLDİRİMİ
 */
export async function createLibraryAddNotification(bookId) {
  return createActivityNotification('library_add', {
    book_id: Number(bookId),
  });
}

/**
 * PANO YORUM BİLDİRİMİ
 */
export async function createPanoCommentNotification(commentId) {
  return postAuthenticatedNotification('/api/notifications/pano-comment', {
    comment_id: Number(commentId),
  });
}

export async function createQuoteCommentNotification(commentId) {
  return postAuthenticatedNotification('/api/notifications/quote-comment', {
    comment_id: Number(commentId),
  });
}

/**
 * YENİ BÖLÜM BİLDİRİMİ
 */
export async function createNewChapterNotifications(_actorUsername, _bookId, chapterId) {
  // Takipçilerin email'leri istemciye gelmez; bildirimi veritabanı gönderir.
  const { error } = await supabase.rpc('notify_new_chapter', { p_chapter_id: Number(chapterId) });
  if (error) console.error('New chapter notification error:', error);
}
