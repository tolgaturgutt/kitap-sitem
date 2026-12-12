// Okuma ekranının herkese açık verisi. Bütün sorgular AYNI ANDA gönderilir
// (eskiden 10+ sorgu sırayla bekleniyordu).
export async function fetchChapterPublicData(client, bookId, chapterId) {
  const [chapterResult, bookResult, allResult, likesResult, countsResult] = await Promise.all([
    client.from('chapters').select('*').eq('id', chapterId).single(),
    client
      .from('books')
      .select('*, co_author:profiles!co_author_id(username, email, role, avatar_url)')
      .eq('id', bookId)
      .single(),
    client.from('chapters').select('id, title, is_draft').eq('book_id', bookId).order('order_no', { ascending: true }),
    client.from('chapter_votes').select('*', { count: 'exact', head: true }).eq('chapter_id', chapterId),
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
  const adminEmails = [book.user_email, hasCoAuthor ? book.co_author.email : null].filter(Boolean);

  const [profileResult, adminResult] = await Promise.all([
    book.user_email
      ? client.from('profiles').select('username, avatar_url, email,role').eq('email', book.user_email).maybeSingle()
      : Promise.resolve({ data: null }),
    adminEmails.length
      ? client.from('announcement_admins').select('user_email').in('user_email', adminEmails)
      : Promise.resolve({ data: [] }),
  ]);

  const adminSet = new Set((adminResult.data || []).map((row) => row.user_email));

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
    authorIsAdmin: Boolean(book.user_email && adminSet.has(book.user_email)),
    coAuthorProfile: hasCoAuthor ? book.co_author : null,
    coAuthorIsAdmin: Boolean(hasCoAuthor && adminSet.has(book.co_author.email)),
    likes: likesResult.count || 0,
    paraCommentCounts,
  };
}
