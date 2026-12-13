import { createClient } from '@supabase/supabase-js';
import { getFirebaseMessaging } from '@/lib/firebaseAdmin';

function getSupabaseAdmin() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Supabase server env eksik.');
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function cleanData(data = {}) {
  const cleaned = {};

  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    cleaned[key] = String(value);
  }

  return cleaned;
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const isExpoToken = (token) => /^Expo(nent)?PushToken\[/.test(String(token || ''));

// iOS uygulaması (Expo) push kimlikleri Expo'nun push servisi üzerinden gönderilir;
// Expo bunları Apple'a (APNs) iletir. Android ve eski uygulama Firebase (FCM) ile devam eder.
async function sendViaExpo(tokens, { title, body, data }) {
  const invalid = [];
  let successCount = 0;
  let failureCount = 0;
  for (let i = 0; i < tokens.length; i += 100) {
    const chunk = tokens.slice(i, i + 100);
    try {
      const response = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(
          chunk.map((to) => ({ to, title, body, data, sound: 'default', priority: 'high' }))
        ),
      });
      const result = await response.json().catch(() => ({}));
      const tickets = Array.isArray(result?.data) ? result.data : [];
      chunk.forEach((token, index) => {
        const ticket = tickets[index];
        if (ticket?.status === 'ok') {
          successCount += 1;
          return;
        }
        failureCount += 1;
        if (ticket?.details?.error === 'DeviceNotRegistered') invalid.push(token);
        console.error('[sendPushToUserEmail] expo send error:', { token, ticket, httpStatus: response.status });
      });
    } catch (error) {
      failureCount += chunk.length;
      console.error('[sendPushToUserEmail] expo request error:', error);
    }
  }
  return { successCount, failureCount, invalid };
}

export async function sendPushToUserEmail({
  recipientEmail,
  title,
  body,
  data = {},
}) {
  if (!recipientEmail) {
    return {
      ok: false,
      reason: 'recipientEmail yok',
      successCount: 0,
      failureCount: 0,
    };
  }

  const supabaseAdmin = getSupabaseAdmin();

  const { data: tokenRows, error: tokenError } = await supabaseAdmin
    .from('push_tokens')
    .select('token, platform')
    .eq('user_email', recipientEmail);

  if (tokenError) {
    console.error('[sendPushToUserEmail] token query error:', tokenError);
    throw tokenError;
  }

  const rows = (tokenRows || []).filter((row) => row?.token);
  const expoTokens = [...new Set(rows.filter((row) => row.platform === 'ios' || isExpoToken(row.token)).map((row) => row.token))];
  const fcmTokens = [...new Set(rows.filter((row) => !(row.platform === 'ios' || isExpoToken(row.token))).map((row) => row.token))];

  if (expoTokens.length === 0 && fcmTokens.length === 0) {
    return {
      ok: true,
      reason: 'Kullanıcının kayıtlı push tokeni yok.',
      successCount: 0,
      failureCount: 0,
    };
  }

  const notificationTitle = title || 'KitapLab';
  const notificationBody = body || 'Yeni bildirimin var.';
  const payloadData = cleanData({
    ...data,
    title: notificationTitle,
    body: notificationBody,
    source: 'kitaplab',
  });

  const invalidTokens = [];
  let successCount = 0;
  let failureCount = 0;

  if (fcmTokens.length > 0) {
    const response = await getFirebaseMessaging().sendEachForMulticast({
      tokens: fcmTokens,
      // Görünür bildirim: uygulama arka plandayken / kapalıyken Android bunu
      // kendisi gösterir. Yeni (Expo) uygulama data-only mesajları kendiliğinden
      // göstermediği için gerekli. Eski Capacitor uygulamasında da arka planda
      // sistem, ön planda uygulamanın kendi servisi tek bir bildirim gösterir.
      notification: {
        title: notificationTitle,
        body: notificationBody,
      },
      data: payloadData,
      android: {
        priority: 'high',
        notification: {
          sound: 'default',
          ...(data?.notification_id ? { tag: `kitaplab-${data.notification_id}` } : {}),
        },
      },
    });

    successCount += response.successCount;
    failureCount += response.failureCount;

    response.responses.forEach((item, index) => {
      if (item.success) return;

      const code = item.error?.code;

      console.error('[sendPushToUserEmail] token send error:', {
        token: fcmTokens[index],
        code,
        message: item.error?.message,
      });

      if (
        code === 'messaging/registration-token-not-registered' ||
        code === 'messaging/invalid-registration-token'
      ) {
        invalidTokens.push(fcmTokens[index]);
      }
    });
  }

  if (expoTokens.length > 0) {
    const expoResult = await sendViaExpo(expoTokens, {
      title: notificationTitle,
      body: notificationBody,
      data: payloadData,
    });
    successCount += expoResult.successCount;
    failureCount += expoResult.failureCount;
    invalidTokens.push(...expoResult.invalid);
  }

  if (invalidTokens.length > 0) {
    await supabaseAdmin
      .from('push_tokens')
      .delete()
      .in('token', invalidTokens);
  }

  return {
    ok: true,
    successCount,
    failureCount,
    deletedInvalidTokens: invalidTokens.length,
  };
}
