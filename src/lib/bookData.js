// Kitap detay sayfasının herkese açık verisi (giriş yapmamış bir okurun gördüğü hali).
// Sunucuda önbellekli çekilir; sayfa açıldığında tarayıcı kullanıcıya özel kısımları tazeler.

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
    const { data } = await client.from('profiles').select('*').eq('id', book.user_id).maybeSingle();
    if (data) return data;
  }
  if (book.username) {
    const { data } = await client.from('profiles').select('*').eq('username', book.username).maybeSingle();
    if (data) return data;
  }
  if (book.user_email) {
    const { data } = await client.from('profiles').select('*').eq('email', book.user_email).maybeSingle();
    if (data) return data;
  }
  return null;
}

export async function fetchBookPublicData(client, id) {
  const [{ data: book, error: bookError }, chapters, { count: follows }] = await Promise.all([
    client.from('books').select('*').eq('id', id).single(),
    loadChapters(client, id),
    client.from('follows').select('*', { count: 'exact', head: true }).eq('book_id', id),
  ]);

  if (bookError || !book) return null;

  const [authorProfile, coAuthorProfile] = await Promise.all([
    loadAuthorProfile(client, book),
    book.co_author_id && book.co_author_status === 'accepted'
      ? client.from('profiles').select('*').eq('id', book.co_author_id).maybeSingle().then(({ data }) => data || null)
      : Promise.resolve(null),
  ]);

  const targetEmail = authorProfile?.email || book.user_email;
  const coAuthorEmail = coAuthorProfile?.email;
  const emailsToCheck = [...new Set([targetEmail, coAuthorEmail].filter(Boolean))];
  let adminEmailSet = new Set();
  if (emailsToCheck.length) {
    const { data: adminRows } = await client
      .from('announcement_admins')
      .select('user_email')
      .in('user_email', emailsToCheck);
    adminEmailSet = new Set((adminRows || []).map((row) => row.user_email));
  }

  const publishedChapters = (chapters || []).filter((chapter) => !chapter.is_draft);
  const sum = (key) => publishedChapters.reduce((acc, chapter) => acc + (Number(chapter[key]) || 0), 0);

  return {
    book,
    authorProfile,
    coAuthorProfile,
    coAuthorIsAdmin: Boolean(coAuthorEmail && adminEmailSet.has(coAuthorEmail)),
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
    authorIsAdmin: Boolean(targetEmail && adminEmailSet.has(targetEmail)),
  };
}
