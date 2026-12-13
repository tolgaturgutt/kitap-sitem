'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';

const DURATIONS = [
  { value: '1', label: '1 gün' },
  { value: '3', label: '3 gün' },
  { value: '7', label: '7 gün' },
  { value: '30', label: '30 gün' },
  { value: 'permanent', label: 'Kalıcı' },
];

export const isCurrentlyBanned = (p) =>
  Boolean(p?.is_banned && (!p.banned_until || new Date(p.banned_until) > new Date()));

export const formatBanUntil = (p) =>
  p?.banned_until
    ? new Date(p.banned_until).toLocaleString('tr-TR', { dateStyle: 'long', timeStyle: 'short' })
    : 'Kalıcı';

// Admin ban / ban kaldırma penceresi (profil sayfası + admin paneli).
// İşlem sunucudaki /api/admin/moderation üzerinden yapılır: profil + giriş yasağı + push.
export default function AdminBanDialog({ target, onClose, onDone }) {
  const banned = isCurrentlyBanned(target);
  const [duration, setDuration] = useState('7');
  const [reason, setReason] = useState('');
  const [hideContent, setHideContent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(action) {
    if (busy) return;
    if (action === 'ban' && !reason.trim()) {
      toast.error('Ban sebebini yaz. Kullanıcı bunu görecek.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch('/api/admin/moderation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
        body: JSON.stringify({
          action,
          user_id: target.id,
          duration_days: action === 'ban' && duration !== 'permanent' ? Number(duration) : null,
          reason: reason.trim(),
          hide_content: hideContent,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'İşlem başarısız.');
      (result.warnings || []).forEach((w) => toast(w));
      toast.success(action === 'ban' ? `@${target.username} banlandı.` : 'Yasak kaldırıldı.');
      onDone?.(result.profile);
      onClose?.();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-sm rounded-3xl border border-red-500/30 bg-white p-6 shadow-2xl dark:bg-[#111]" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-sm font-black uppercase dark:text-white">
          {banned ? 'Yasaklı kullanıcı' : 'Kullanıcıyı banla'} · @{target.username}
        </h3>

        {banned ? (
          <div className="mt-4 space-y-2 rounded-2xl bg-red-50 p-4 text-xs text-red-700 dark:bg-red-900/20 dark:text-red-300">
            <p><b>Sebep:</b> {target.ban_reason || '—'}</p>
            <p><b>Bitiş:</b> {formatBanUntil(target)}</p>
            {target.content_hidden ? <p>İçerikleri gizli.</p> : null}
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div>
              <p className="mb-2 text-[10px] font-black uppercase text-gray-400">Süre</p>
              <div className="flex flex-wrap gap-2">
                {DURATIONS.map((d) => (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => setDuration(d.value)}
                    className={`rounded-xl px-3 py-2 text-xs font-bold ${duration === d.value ? 'bg-red-600 text-white' : 'bg-gray-100 text-gray-600 dark:bg-white/5 dark:text-gray-300'}`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              placeholder="Sebep (kullanıcı görecek). Örn: Yorumlarda küfür ve hakaret"
              className="h-24 w-full resize-none rounded-xl border bg-gray-50 p-3 text-xs outline-none focus:border-red-500 dark:border-white/10 dark:bg-black dark:text-white"
              autoFocus
            />
            <label className="flex cursor-pointer items-start gap-3 text-xs dark:text-gray-300">
              <input type="checkbox" checked={hideContent} onChange={(e) => setHideContent(e.target.checked)} className="mt-0.5 h-4 w-4 accent-red-600" />
              <span>
                <b>İçeriklerini de gizle</b>
                <span className="block text-gray-500">Yorumları, panoları ve alıntıları herkesten gizlenir. Kitapları etkilenmez.</span>
              </span>
            </label>
          </div>
        )}

        <div className="mt-5 flex gap-3">
          <button type="button" onClick={onClose} className="flex-1 rounded-xl bg-gray-100 py-3 text-[10px] font-black uppercase text-gray-500 dark:bg-white/5">
            Vazgeç
          </button>
          {banned ? (
            <button type="button" disabled={busy} onClick={() => submit('unban')} className="flex-1 rounded-xl bg-green-600 py-3 text-[10px] font-black uppercase text-white disabled:opacity-50">
              {busy ? '...' : 'Yasağı kaldır'}
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={() => submit('ban')} className="flex-1 rounded-xl bg-red-600 py-3 text-[10px] font-black uppercase text-white disabled:opacity-50">
              {busy ? '...' : 'Banla 🔨'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
