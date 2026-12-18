// Kitap detay sayfasının herkese açık verisi (giriş yapmamış bir okurun gördüğü hali).
// Sunucuda önbellekli çekilir; sayfa açıldığında tarayıcı kullanıcıya özel kısımları tazeler.

import { BOOK_COLS, PROFILE_COLS } from './columns';
import { fetchAdminIds } from './bookStats';

async function loadChapters(client, id) {
  const result = await client
    .from('chapters')
    .select('id, title, is_draft, order_no, views, word_count, audio_duration_seconds, image_count')
    .eq('book_id', id)
    .order('order_no', { ascending: true });
  if (!result.error) return result.data;
  const fallback = await client
    .from('chapters')
    .select('id, title, is_draft, order_no, views, word_count, audio_duration_seconds')
    .eq('book_id', id)
    .order('order_no', { ascending: true });
  return fallback.data;
}

async function loadAuthorProfile(client, book) {
  if (book.user_id) {
    const { data } = await client.from('profiles').select(PROFILE_COLS).eq('id', book.user_id).maybeSingle();
    if (data) return data;
  }
  if (book.username) {
    const { data } = await client.from('profiles').select(PROFILE_COLS).eq('username', book.username).maybeSingle();
    if (data) return data;
  }
  return null;
}

export async function fetchBookPublicData(client, id) {
  const [{ data: book, error: bookError }, chapters, { count: follows }] = await Promise.all([
    client.from('books').select(BOOK_COLS).eq('id', id).single(),
    loadChapters(client, id),
    client.from('follows').select('id', { count: 'exact', head: true }).eq('book_id', id),
  ]);

  if (bookError || !book) return null;

  const [authorProfile, coAuthorProfile] = await Promise.all([
    loadAuthorProfile(client, book),
    book.co_author_id && book.co_author_status === 'accepted'
      ? client.from('profiles').select(PROFILE_COLS).eq('id', book.co_author_id).maybeSingle().then(({ data }) => data || null)
      : Promise.resolve(null),
  ]);

  const adminIds = await fetchAdminIds(client);
  const authorId = authorProfile?.id || book.user_id;
  const coAuthorId = coAuthorProfile?.id;

  const publishedChapters = (chapters || []).filter((chapter) => !chapter.is_draft);
  const sum = (key) => publishedChapters.reduce((acc, chapter) => acc + (Number(chapter[key]) || 0), 0);

  return {
    book,
    authorProfile,
    coAuthorProfile,
    coAuthorIsAdmin: Boolean(coAuthorId && adminIds.includes(coAuthorId)),
    chapters: publishedChapters,
    stats: {
      views: sum('views'),
      votes: book.total_votes || 0,
      follows: follows || 0,
      comments: book.total_comment_count || 0,
      chapters: publishedChapters.length,
      words: sum('word_count'),
      duration: sum('audio_duration_seconds'),
      images: sum('image_count'),
    },
    isFollowing: false,
    user: null,
    isAdmin: false,
    authorIsAdmin: Boolean(authorId && adminIds.includes(authorId)),
  };
}
