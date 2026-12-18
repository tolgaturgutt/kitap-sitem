// Okuma ekranının herkese açık verisi. Bütün sorgular AYNI ANDA gönderilir
// (eskiden 10+ sorgu sırayla bekleniyordu).
import { BOOK_COLS } from './columns';
import { fetchAdminIds } from './bookStats';

export async function fetchChapterPublicData(client, bookId, chapterId) {
  const [chapterResult, bookResult, allResult, likesResult, countsResult] = await Promise.all([
    client.from('chapters').select('*').eq('id', chapterId).single(),
    client
      .from('books')
      .select(`${BOOK_COLS}, co_author:profiles!co_author_id(id, username, role, avatar_url)`)
      .eq('id', bookId)
      .single(),
    client.from('chapters').select('id, title, is_draft').eq('book_id', bookId).order('order_no', { ascending: true }),
    client.from('chapter_votes').select('id', { count: 'exact', head: true }).eq('chapter_id', chapterId),
    client
      .from('comments')
      .select('paragraph_id, paragraph_key')
      .eq('chapter_id', chapterId)
      .not('paragraph_id', 'is', null),
  ]);

  const chapter = chapterResult.data;
  const book = bookResult.data;
  if (chapterResult.error || !chapter || !book) return null;

  const hasCoAuthor = Boolean(book.co_author_id && book.co_author_status === 'accepted' && book.co_author);
  const [profileResult, adminIds] = await Promise.all([
    book.user_id
      ? client.from('profiles').select('id, username, avatar_url, role').eq('id', book.user_id).maybeSingle()
      : Promise.resolve({ data: null }),
    fetchAdminIds(client),
  ]);

  const paraCommentCounts = {};
  (countsResult.data || []).forEach((comment) => {
    if (comment.paragraph_id !== null) {
      const target = comment.paragraph_key || `${comment.paragraph_id}`;
      paraCommentCounts[target] = (paraCommentCounts[target] || 0) + 1;
    }
  });

  return {
    book,
    chapter,
    allChapters: allResult.data || [],
    authorProfile: profileResult.data || null,
    authorIsAdmin: Boolean(book.user_id && adminIds.includes(book.user_id)),
    coAuthorProfile: hasCoAuthor ? book.co_author : null,
    coAuthorIsAdmin: Boolean(hasCoAuthor && adminIds.includes(book.co_author_id)),
    likes: likesResult.count || 0,
    paraCommentCounts,
  };
}
