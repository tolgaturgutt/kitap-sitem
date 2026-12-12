// Ana sayfanın herkese açık verileri.
// Hem sunucuda (hızlı ilk açılış, önbellekli) hem tarayıcıda (yedek) aynı kodla çekilir.
import { BOOK_LIST_STATS_SELECT, normalizeBookStat } from '@/lib/bookStats';

const RECENT_CHAPTERS_SELECT =
  'id, title, created_at, published_at, book_id, is_draft, books!inner(title, cover_url, username, is_draft, user_email, user_id, co_author_id, co_author_status, profiles:user_id(username, avatar_url, email,role), co_author:profiles!co_author_id(username, email, role))';

export async function fetchHomePublicData(client) {
  const [
    { data: adminRows },
    { data: categoriesData, error: categoriesError },
    { data: recentChaps, error: recentChaptersError },
    { data: editorsData, error: editorsError },
    { data: topReadData, error: topReadError },
    { data: featuredData, error: featuredError },
    { data: homeFeaturedData, error: homeFeaturedError },
  ] = await Promise.all([
    client.from('announcement_admins').select('user_email'),
    client
      .from('categories')
      .select('id,name,slug,image_url,priority')
      .eq('is_active', true)
      .order('priority', { ascending: false }),
    client
      .from('chapters')
      .select(RECENT_CHAPTERS_SELECT)
      .eq('books.is_draft', false)
      .eq('is_draft', false)
      .order('published_at', { ascending: false, nullsFirst: false })
      .limit(20),
    client
      .from('book_list_stats')
      .select(BOOK_LIST_STATS_SELECT)
      .eq('is_editors_choice', true)
      .order('total_views', { ascending: false })
      .limit(10),
    client
      .from('book_list_stats')
      .select(BOOK_LIST_STATS_SELECT)
      .order('total_views', { ascending: false })
      .limit(20),
    client
      .from('book_list_stats')
      .select(BOOK_LIST_STATS_SELECT)
      .order('interaction_score', { ascending: false })
      .order('total_views', { ascending: false })
      .limit(15),
    client
      .from('books')
      .select('id, title, cover_url, summary, category, username, user_email, profiles:user_id(username, email, role)')
      .eq('is_home_featured', true)
      .eq('is_draft', false)
      .maybeSingle(),
  ]);

  const requestError =
    categoriesError || recentChaptersError || editorsError || topReadError || featuredError;
  if (requestError) throw requestError;

  const emails = (adminRows || []).map((row) => row.user_email);
  const categories = categoriesData || [];
  const topCategoryNames = categories.slice(0, 5).map((category) => category.name);

  const { data: categoryData, error: categoryBooksError } = topCategoryNames.length
    ? await client.rpc('get_home_category_books', {
        p_categories: topCategoryNames,
        p_per_category: 10,
      })
    : { data: [], error: null };
  if (categoryBooksError) throw categoryBooksError;

  const booksByCategory = Object.fromEntries(topCategoryNames.map((category) => [category, []]));
  (categoryData || []).forEach((book) => {
    if (booksByCategory[book.category]) {
      booksByCategory[book.category].push(normalizeBookStat(book, emails));
    }
  });

  const latestChapters = (recentChaps || []).map((chapter) => {
    const bookOwnerEmail = chapter.books?.profiles?.email || chapter.books?.user_email;
    const hasAcceptedCoAuthor =
      chapter.books?.co_author_id &&
      chapter.books?.co_author_status === 'accepted' &&
      chapter.books?.co_author;
    const coAuthorEmail = chapter.books?.co_author?.email;

    return {
      ...chapter,
      books: {
        ...chapter.books,
        username: chapter.books?.profiles?.username || chapter.books?.username,
        role: chapter.books?.profiles?.role,
        co_author_name: hasAcceptedCoAuthor ? chapter.books.co_author.username : null,
        co_author_role: hasAcceptedCoAuthor ? chapter.books.co_author.role : null,
        co_author_is_admin: Boolean(coAuthorEmail && emails.includes(coAuthorEmail)),
      },
      is_admin: emails.includes(bookOwnerEmail),
    };
  });

  return {
    adminEmails: emails,
    categories,
    editorsChoiceBooks: (editorsData || []).map((book) => normalizeBookStat(book, emails)),
    topReadBooks: (topReadData || []).map((book) => normalizeBookStat(book, emails)),
    featuredBooks: (featuredData || []).map((book) => normalizeBookStat(book, emails)),
    homeFeaturedBook:
      !homeFeaturedError && homeFeaturedData
        ? {
            ...homeFeaturedData,
            username: homeFeaturedData.profiles?.username || homeFeaturedData.username,
            role: homeFeaturedData.profiles?.role,
            is_admin: emails.includes(homeFeaturedData.profiles?.email || homeFeaturedData.user_email),
          }
        : null,
    latestChapters,
    booksByCategory,
  };
}
