// Herkese açık okunabilen tablolarda email sütunları SEÇİLMEZ.
// (Veritabanında bu sütunların okuma izni kaldırılacak; `select('*')`
// kullanmak o zaman hata verir. Bu tablolarda hep bu listeleri kullan.)

export const PROFILE_COLS =
  'id, username, full_name, bio, avatar_url, banner_url, role, is_admin, instagram, instagram_url, twitter_url, website_url, created_at, updated_at, premium_expires_at, plus_expires_at, is_banned, ban_reason, banned_until, banned_at, banned_by, content_hidden';

export const BOOK_COLS =
  'id, created_at, title, summary, username, category, cover_url, is_editors_choice, views, is_completed, is_draft, user_id, view_count, total_comment_count, total_votes, co_author_id, co_author_status, trailer_url, book_type, is_home_featured';

export const PANO_COLS =
  'id, user_id, username, title, content, book_id, chapter_id, created_at, updated_at, is_pinned, image_url, poll_question, poll_allows_multiple, expires_at';

export const COMMENT_COLS =
  'id, created_at, content, book_id, paragraph_id, username, chapter_id, user_id, parent_id, paragraph_key';

export const PANO_COMMENT_COLS = 'id, pano_id, parent_id, username, content, created_at, user_id';

export const EVENT_COLS =
  'id, title, description, theme, start_date, end_date, max_participants, image_url, is_active, created_at, competition_word, min_words, max_words, reward_system_enabled, rewards_distributed_at';

export const EVENT_PARTICIPANT_COLS =
  'id, event_id, user_id, username, book_id, chapter_id, submitted_at, status, is_finalist, vote_count, is_champion, placement';
