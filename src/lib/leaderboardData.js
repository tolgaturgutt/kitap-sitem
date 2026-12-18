import { fetchAdminIds } from './bookStats';

// Liderlik tablosu hesaplaması. Çok sayıda okuma kaydını taradığı için
// sunucuda yapılır ve birkaç dakika önbellekte tutulur; tarayıcıya sadece
// küçük sonuç listesi gider.
const CHAPTER_VIEWS_PAGE_SIZE = 1000;

async function fetchChapterViewsSince(client, startDate) {
  const allViews = [];

  for (let from = 0; ; from += CHAPTER_VIEWS_PAGE_SIZE) {
    const { data, error } = await client
      .from('chapter_views')
      .select('chapter_id, created_at, chapters!inner (book_id, is_draft, books!inner (id, title, cover_url, view_count, user_id, username, is_draft, profiles:user_id (username, role)))')
      .gte('created_at', startDate.toISOString())
      .order('created_at', { ascending: true })
      .range(from, from + CHAPTER_VIEWS_PAGE_SIZE - 1);

    if (error) {
      console.error('Okuma verileri alınamadı:', error);
      break;
    }

    allViews.push(...(data || []));
    if (!data || data.length < CHAPTER_VIEWS_PAGE_SIZE) break;
  }

  return allViews;
}

function rankBooksByViews(views, metricName) {
  const booksById = new Map();

  views.forEach(item => {
    const book = item.chapters?.books;
    if (!book || item.chapters?.is_draft || book.is_draft) return;

    const current = booksById.get(book.id) || { ...book, [metricName]: 0 };
    current[metricName] += 1;
    booksById.set(book.id, current);
  });

  return [...booksById.values()]
    .sort((left, right) => right[metricName] - left[metricName]);
}


export async function computeLeaderboard(client) {
  const result = {
    adminIds: [],
    adminUsernames: [],
    topWriters: [],
    topCommenters: [],
    weeklyTopBooks: [],
    monthlyTopBooks: [],
    allTimeTopBooks: [],
    lastWeekChampions: { writer: null, commenter: null, book: null },
  };
        result.adminIds = await fetchAdminIds(client);
        // Yazar/yorumcu listeleri kullanıcı adıyla gelir; admin rozeti için adlar.
        if (result.adminIds.length) {
          const { data: adminProfiles } = await client.from('profiles').select('username').in('id', result.adminIds);
          result.adminUsernames = (adminProfiles || []).map((row) => `${row.username || ''}`.toLowerCase()).filter(Boolean);
        }

        // Hafta/ay sınırları Türkiye saatine göre (UTC+3) hesaplanır; böylece
        // sunucu hangi saat diliminde çalışırsa çalışsın sonuç aynı olur.
        const TR_OFFSET_MS = 3 * 60 * 60 * 1000;
        const now = new Date();
        const trNow = new Date(now.getTime() + TR_OFFSET_MS); // UTC alanları = TR yerel saat
        const day = trNow.getUTCDay();
        const dayOffset = day === 0 ? -6 : 1 - day;
        const trWeekStart = new Date(trNow);
        trWeekStart.setUTCDate(trNow.getUTCDate() + dayOffset);
        trWeekStart.setUTCHours(14, 0, 0, 0);
        if (trNow < trWeekStart) trWeekStart.setUTCDate(trWeekStart.getUTCDate() - 7);
        const weekStart = new Date(trWeekStart.getTime() - TR_OFFSET_MS);

        const lastWeekStart = new Date(weekStart.getTime() - 7 * 24 * 60 * 60 * 1000);
        const monthStart = new Date(Date.UTC(trNow.getUTCFullYear(), trNow.getUTCMonth(), 1) - TR_OFFSET_MS);
        const periodStart = new Date(
          Math.min(lastWeekStart.getTime(), monthStart.getTime())
        );
        const periodViews = await fetchChapterViewsSince(client, periodStart);

        let weeklyBooks = rankBooksByViews(
          periodViews.filter(
            view => new Date(view.created_at).getTime() >= weekStart.getTime()
          ),
          'weekly_reads'
        );
        const lastWeekBooks = rankBooksByViews(
          periodViews.filter(view => {
            const createdAt = new Date(view.created_at).getTime();
            return (
              createdAt >= lastWeekStart.getTime()
              && createdAt < weekStart.getTime()
            );
          }),
          'weekly_reads'
        ).slice(0, 10);
        let monthlyBooks = rankBooksByViews(
          periodViews.filter(
            view => new Date(view.created_at).getTime() >= monthStart.getTime()
          ),
          'monthly_reads'
        );

        const { data: allBooksRaw, error: allBooksError } = await client
          .from('books')
          .select('id, title, cover_url, created_at, is_completed, user_id, username, is_draft, chapters (views, is_draft), profiles:user_id (username, role)')
          .eq('is_draft', false);
        if (allBooksError) throw allBooksError;

        const booksWithTotals = (allBooksRaw || [])
          .map(book => ({
            ...book,
            totalViews: (book.chapters || [])
              .filter(chapter => !chapter.is_draft)
              .reduce((sum, chapter) => sum + (chapter.views || 0), 0),
            username: book.profiles?.username || book.username,
          }));

        const monthlyById = new Map(monthlyBooks.map(book => [book.id, book]));
        const weeklyById = new Map(weeklyBooks.map(book => [book.id, book]));

        booksWithTotals.forEach(book => {
          if (new Date(book.created_at).getTime() < monthStart.getTime()) return;

          const monthlyBook = monthlyById.get(book.id);
          const unloggedReads = Math.max(
            book.totalViews - (monthlyBook?.monthly_reads || 0),
            0
          );
          if (unloggedReads === 0) return;

          monthlyById.set(book.id, {
            ...(monthlyBook || book),
            monthly_reads: (monthlyBook?.monthly_reads || 0) + unloggedReads,
          });

          const weeklyBook = weeklyById.get(book.id);
          weeklyById.set(book.id, {
            ...(weeklyBook || book),
            weekly_reads: (weeklyBook?.weekly_reads || 0) + unloggedReads,
          });
        });

        monthlyBooks = [...monthlyById.values()]
          .sort((left, right) => right.monthly_reads - left.monthly_reads)
          .slice(0, 10);
        weeklyBooks = [...weeklyById.values()]
          .sort((left, right) => right.weekly_reads - left.weekly_reads)
          .slice(0, 10);

        result.weeklyTopBooks = (weeklyBooks);
        result.monthlyTopBooks = (monthlyBooks);

        const allTimeBooks = booksWithTotals
          .sort((left, right) => right.totalViews - left.totalViews)
          .slice(0, 10);
        result.allTimeTopBooks = (allTimeBooks);

        const [
          writersResult,
          commentersResult,
          championWriterResult,
          championCommenterResult,
        ] = await Promise.all([
          client.rpc('get_weekly_top_writers', {
            start_date: weekStart.toISOString(),
          }),
          client.rpc('get_top_commenters', {
            start_date: weekStart.toISOString(),
          }),
          client.rpc('get_period_top_writer', {
            start_date: lastWeekStart.toISOString(),
            end_date: weekStart.toISOString(),
          }),
          client.rpc('get_period_top_commenter', {
            start_date: lastWeekStart.toISOString(),
            end_date: weekStart.toISOString(),
          }),
        ]);

        const requestError =
          writersResult.error ||
          commentersResult.error ||
          championWriterResult.error ||
          championCommenterResult.error;
        if (requestError) throw requestError;

        result.topWriters = ((writersResult.data || []).map(writer => ({
          userId: writer.username,
          username: writer.username,
          avatar: writer.avatar_url,
          role: writer.role,
          totalWords: writer.total_words,
        })));
        result.topCommenters = ((commentersResult.data || []).map(user => ({
          userId: user.username,
          username: user.username,
          avatar: user.avatar_url,
          role: user.role,
          count: user.comment_count,
        })));

        const championWriter = championWriterResult.data?.[0];
        const championCommenter = championCommenterResult.data?.[0];
        const championBook = lastWeekBooks[0];
        result.lastWeekChampions = ({
          writer: championWriter ? {
            username: championWriter.username,
            avatar: championWriter.avatar_url,
            role: championWriter.role,
            totalWords: championWriter.total_words,
          } : null,
          commenter: championCommenter ? {
            username: championCommenter.username,
            avatar: championCommenter.avatar_url,
            role: championCommenter.role,
            count: championCommenter.count,
          } : null,
          book: championBook ? {
            id: championBook.id,
            title: championBook.title,
            cover_url: championBook.cover_url,
            weekly_reads: championBook.weekly_reads,
          } : null,
        });

  return result;
}
