// Yeni duyuru yayınlandığında:
//  1) Tüm kullanıcılara site içi bildirim (zil) oluşturur,
//  2) Mobil uygulaması olan herkese push bildirimi gönderir.
// Sadece yöneticiler (announcement_admins) çağırabilir. Aynı duyuru iki kez gönderilmez.
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getFirebaseMessaging } from '@/lib/firebaseAdmin';

export const runtime = 'nodejs';
export const maxDuration = 60;

const PAGE_SIZE = 1000;
const INSERT_CHUNK = 500;
const FCM_CHUNK = 500; // Firebase tek seferde en fazla 500 cihaz kabul eder.

function createSupabaseClient(key) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url || !key) throw new Error('Supabase sunucu ayarları eksik.');
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function chunk(list, size) {
  const result = [];
  for (let index = 0; index < list.length; index += size) {
    result.push(list.slice(index, index + size));
  }
  return result;
}

function isMissingColumnError(error) {
  const text = `${error?.code || ''} ${error?.message || ''}`;
  return /42703|PGRST204|announcement_id/.test(text);
}

async function fetchAllRows(admin, table, columns) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await admin
      .from(table)
      .select(columns)
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

function shorten(text, max) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export async function POST(request) {
  try {
    const accessToken = (request.headers.get('authorization') || '').replace('Bearer ', '').trim();
    if (!accessToken) {
      return NextResponse.json({ error: 'Oturum bulunamadı.' }, { status: 401 });
    }

    const authClient = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    const admin = createSupabaseClient(process.env.SUPABASE_SERVICE_ROLE_KEY);

    const {
      data: { user },
      error: userError,
    } = await authClient.auth.getUser(accessToken);
    if (userError || !user?.email) {
      return NextResponse.json({ error: 'Kullanıcı doğrulanamadı.' }, { status: 401 });
    }

    // Sadece yöneticiler duyuru bildirimi gönderebilir.
    const { data: adminRow } = await admin
      .from('announcement_admins')
      .select('user_email')
      .eq('user_email', user.email)
      .maybeSingle();
    if (!adminRow) {
      return NextResponse.json({ error: 'Bu işlem için yetkin yok.' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const announcementId = body?.announcement_id;
    if (!announcementId) {
      return NextResponse.json({ error: 'Duyuru kimliği eksik.' }, { status: 400 });
    }

    const { data: announcement, error: announcementError } = await admin
      .from('announcements')
      .select('id, title, content, is_active')
      .eq('id', announcementId)
      .maybeSingle();
    if (announcementError || !announcement) {
      return NextResponse.json({ error: 'Duyuru bulunamadı.' }, { status: 404 });
    }
    if (announcement.is_active === false) {
      return NextResponse.json({ ok: true, skipped: true, reason: 'Duyuru pasif.' });
    }

    // Aynı duyuru için daha önce bildirim gönderildiyse tekrar gönderme.
    let hasAnnouncementColumn = true;
    const { count: existingCount, error: existingError } = await admin
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('type', 'announcement')
      .eq('announcement_id', String(announcement.id));
    if (existingError) {
      if (!isMissingColumnError(existingError)) throw existingError;
      hasAnnouncementColumn = false;
    } else if (existingCount > 0) {
      return NextResponse.json({ ok: true, skipped: true, reason: 'Bu duyuru için bildirim zaten gönderildi.' });
    }

    const url = `/?duyuru=${encodeURIComponent(announcement.id)}`;
    const pushTitle = shorten(`📢 ${announcement.title}`, 80);
    const pushBody = shorten(announcement.content, 140) || 'KitapLab’da yeni bir duyuru var.';

    // 1) Site içi bildirimler
    const profiles = await fetchAllRows(admin, 'profiles', 'email');
    const senderEmail = user.email.toLowerCase();
    const recipients = [
      ...new Set(
        profiles
          .map((profile) => profile.email?.trim().toLowerCase())
          .filter((email) => email && email !== senderEmail)
      ),
    ];

    const buildRow = (email, withAnnouncementId) => ({
      recipient_email: email,
      actor_username: 'KitapLab',
      type: 'announcement',
      book_title: announcement.title,
      is_read: false,
      // Push'u aşağıda topluca gönderiyoruz; webhook'un tek tek tekrar göndermesini engelle.
      push_status: 'sent',
      push_sent_at: new Date().toISOString(),
      ...(withAnnouncementId ? { announcement_id: String(announcement.id) } : {}),
    });

    let createdCount = 0;
    for (const emails of chunk(recipients, INSERT_CHUNK)) {
      let { error } = await admin.from('notifications').insert(emails.map((email) => buildRow(email, hasAnnouncementColumn)));
      if (error && hasAnnouncementColumn && isMissingColumnError(error)) {
        hasAnnouncementColumn = false;
        ({ error } = await admin.from('notifications').insert(emails.map((email) => buildRow(email, false))));
      }
      if (error) throw error;
      createdCount += emails.length;
    }

    // 2) Mobil push bildirimleri (uygulaması olan herkes)
    let pushSuccess = 0;
    let pushFailure = 0;
    let pushError = null;
    try {
      const tokenRows = await fetchAllRows(admin, 'push_tokens', 'token, user_email');
      const tokens = [
        ...new Set(
          tokenRows
            .filter((row) => row.user_email?.toLowerCase() !== senderEmail)
            .map((row) => row.token)
            .filter(Boolean)
        ),
      ];

      if (tokens.length > 0) {
        const messaging = getFirebaseMessaging();
        const invalidTokens = [];

        for (const batch of chunk(tokens, FCM_CHUNK)) {
          const response = await messaging.sendEachForMulticast({
            tokens: batch,
            // Mevcut bildirimlerle aynı biçim (uygulama "data" içinden başlığı okuyor).
            data: {
              title: pushTitle,
              body: pushBody,
              type: 'announcement',
              announcement_id: String(announcement.id),
              url,
              source: 'kitaplab',
            },
            android: { priority: 'high' },
          });

          pushSuccess += response.successCount;
          pushFailure += response.failureCount;

          response.responses.forEach((item, index) => {
            const code = item.error?.code;
            if (
              code === 'messaging/registration-token-not-registered' ||
              code === 'messaging/invalid-registration-token'
            ) {
              invalidTokens.push(batch[index]);
            }
          });
        }

        // Artık geçersiz olan cihazları temizle.
        for (const batch of chunk(invalidTokens, INSERT_CHUNK)) {
          await admin.from('push_tokens').delete().in('token', batch);
        }
      }
    } catch (error) {
      // Push başarısız olsa bile site içi bildirimler gönderildi.
      console.error('[notifications/announcement] push hatası:', error);
      pushError = error?.message || String(error);
    }

    return NextResponse.json({
      ok: true,
      notifications: createdCount,
      push: { success: pushSuccess, failure: pushFailure, error: pushError },
    });
  } catch (error) {
    console.error('[notifications/announcement] kritik hata:', error);
    return NextResponse.json({ error: error?.message || 'Bilinmeyen hata.' }, { status: 500 });
  }
}
