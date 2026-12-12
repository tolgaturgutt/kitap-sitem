// Kategori sayfasının herkese açık verisi (sunucuda önbellekli, tarayıcıda yedek).
export async function fetchCategoryData(client, slug) {
  const { data: category } = await client
    .from('categories')
    .select('*')
    .eq('slug', slug)
    .eq('is_active', true)
    .single();

  if (!category) return { category: null, books: [] };

  const [{ data: adminList }, { data: allBooks }] = await Promise.all([
    client.from('announcement_admins').select('user_email'),
    client
      .from('books')
      .select('*, total_comment_count, total_votes, profiles:user_id(username, avatar_url, email, role), co_author:profiles!co_author_id(username, email, role), chapters(id, views, is_draft)')
      .eq('category', category.name)
      .eq('is_draft', false),
  ]);

  const emails = adminList?.map((admin) => admin.user_email) || [];

  const books = (allBooks || [])
    .filter((book) => book.chapters?.some((chapter) => !chapter.is_draft))
    .map((book) => {
      const totalViews = book.chapters
        .filter((chapter) => !chapter.is_draft)
        .reduce((sum, chapter) => sum + (chapter.views || 0), 0);
      const bookOwnerEmail = book.profiles?.email || book.user_email;
      const hasAcceptedCoAuthor = book.co_author_id && book.co_author_status === 'accepted' && book.co_author;
      const coAuthorEmail = book.co_author?.email;
      // Bölüm listesi sayfada gerekmiyor; aktarılan veri küçülsün.
      // eslint-disable-next-line no-unused-vars
      const { chapters, profiles, co_author, ...rest } = book;

      return {
        ...rest,
        username: profiles?.username || book.username,
        role: profiles?.role,
        is_admin: emails.includes(bookOwnerEmail),
        co_author_name: hasAcceptedCoAuthor ? co_author.username : null,
        co_author_role: hasAcceptedCoAuthor ? co_author.role : null,
        co_author_is_admin: coAuthorEmail ? emails.includes(coAuthorEmail) : false,
        totalViews,
        totalVotes: book.total_votes || 0,
        totalComments: book.total_comment_count || 0,
      };
    });

  return { category, books };
}
