import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';

// Admin ban / ban kaldırma.
// - Profil alanları adminin KENDİ oturumuyla güncellenir (veritabanındaki
//   protect_critical_profile_columns koruması yalnızca admin oturumuna izin verir).
// - Supabase Auth girişi (ban_duration) ve push kayıtları sunucu anahtarıyla yönetilir.

const MAX_DAYS = 3650;
const PERMANENT_HOURS = '876000h'; // ~100 yıl

function env() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anonKey || !serviceKey) throw new Error('Supabase sunucu ayarları eksik.');
  return { url, anonKey, serviceKey };
}

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };

export async function POST(request) {
  try {
    const { url, anonKey, serviceKey } = env();
    const accessToken = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!accessToken) return NextResponse.json({ error: 'Oturum bulunamadı.' }, { status: 401 });

    const service = createClient(url, serviceKey, clientOptions);
    const { data: authData, error: authError } = await service.auth.getUser(accessToken);
    const actor = authData?.user;
    if (authError || !actor?.email) return NextResponse.json({ error: 'Oturum doğrulanamadı.' }, { status: 401 });

    const { data: adminRow } = await service
      .from('announcement_admins')
      .select('user_email')
      .ilike('user_email', actor.email)
      .maybeSingle();
    if (!adminRow) return NextResponse.json({ error: 'Bu işlem yalnızca adminler içindir.' }, { status: 403 });

    const body = await request.json().catch(() => ({}));
    const action = body?.action === 'unban' ? 'unban' : body?.action === 'ban' ? 'ban' : null;
    const targetId = typeof body?.user_id === 'string' ? body.user_id : null;
    if (!action || !targetId) return NextResponse.json({ error: 'Eksik bilgi.' }, { status: 400 });
    if (targetId === actor.id) return NextResponse.json({ error: 'Kendini banlayamazsın.' }, { status: 400 });

    const { data: target } = await service.from('profiles').select('id, email, username').eq('id', targetId).maybeSingle();
    if (!target) return NextResponse.json({ error: 'Kullanıcı bulunamadı.' }, { status: 404 });

    if (action === 'ban' && target.email) {
      const { data: targetAdmin } = await service
        .from('announcement_admins')
        .select('user_email')
        .ilike('user_email', target.email)
        .maybeSingle();
      if (targetAdmin) return NextResponse.json({ error: 'Adminler banlanamaz.' }, { status: 400 });
    }

    const rawDays = body?.duration_days;
    const days = rawDays === null || rawDays === undefined || rawDays === '' ? null : Math.round(Number(rawDays));
    if (action === 'ban' && days !== null && (!Number.isFinite(days) || days < 1 || days > MAX_DAYS)) {
      return NextResponse.json({ error: 'Süre 1 ile 3650 gün arasında olmalı.' }, { status: 400 });
    }
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
    const hideContent = action === 'ban' && Boolean(body?.hide_content);
    const now = new Date();
    const bannedUntil = action === 'ban' && days ? new Date(now.getTime() + days * 86400000).toISOString() : null;

    // 1) Profil (adminin kendi oturumuyla)
    const asAdmin = createClient(url, anonKey, {
      ...clientOptions,
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    const patch =
      action === 'ban'
        ? { is_banned: true, ban_reason: reason || null, banned_until: bannedUntil, banned_at: now.toISOString(), banned_by: actor.id, content_hidden: hideContent }
        : { is_banned: false, ban_reason: null, banned_until: null, banned_at: null, banned_by: null, content_hidden: false };
    const { data: updated, error: updateError } = await asAdmin
      .from('profiles')
      .update(patch)
      .eq('id', targetId)
      .select('id, is_banned, ban_reason, banned_until, content_hidden')
      .maybeSingle();
    if (updateError) throw updateError;
    if (!updated || updated.is_banned !== (action === 'ban')) {
      return NextResponse.json({ error: 'Profil güncellenemedi (yetki).' }, { status: 403 });
    }

    // 2) Supabase Auth: banlıyken giriş yapamaz, mevcut oturum yenilenemez
    const warnings = [];
    const { error: authBanError } = await service.auth.admin.updateUserById(targetId, {
      ban_duration: action === 'ban' ? (days ? `${days * 24}h` : PERMANENT_HOURS) : 'none',
    });
    if (authBanError) {
      console.error('[admin/moderation] auth ban error:', authBanError);
      warnings.push('Giriş yasağı ayarlanamadı; veritabanı yasağı yine de aktif.');
    }

    // 3) Ban: banlı kullanıcıya push bildirimi gitmesin
    if (action === 'ban' && target.email) {
      const { error: tokenError } = await service.from('push_tokens').delete().eq('user_email', target.email);
      if (tokenError) console.error('[admin/moderation] push token delete error:', tokenError);
    }

    // 4) Geçmiş
    const { error: historyError } = await service.from('user_bans').insert({
      user_id: targetId,
      action,
      reason: reason || null,
      banned_until: bannedUntil,
      hide_content: hideContent,
      created_by: actor.id,
    });
    if (historyError) console.error('[admin/moderation] history error:', historyError);

    return NextResponse.json({ ok: true, profile: updated, warnings });
  } catch (error) {
    console.error('[admin/moderation] error:', error);
    return NextResponse.json({ error: error?.message || 'İşlem başarısız.' }, { status: 500 });
  }
}
