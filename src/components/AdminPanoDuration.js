'use client';

// Adminler panonun akışta ne kadar kalacağını seçer: gün gün artır/azalt ya da süresiz.
// Normal panolar 1 gün (24 saat) akışta kalır.
export const MAX_PANO_DAYS = 3650;

export function panoDurationLabel(days, forever) {
  if (forever) return 'Süresiz';
  return days <= 1 ? '1 gün (normal)' : `${days} gün`;
}

export function expiryToDuration(pano) {
  if (!pano?.expires_at) return { days: 1, forever: false };
  if (pano.expires_at === 'infinity') return { days: 1, forever: true };
  const end = new Date(pano.expires_at).getTime();
  const start = new Date(pano.created_at).getTime();
  if (!Number.isFinite(end) || !Number.isFinite(start)) return { days: 1, forever: false };
  return { days: Math.max(1, Math.round((end - start) / 86400000)), forever: false };
}

// Pano kaydedildikten sonra çağrılır. Normal süre seçiliyse ve pano yeniyse hiçbir şey yapmaz.
export async function applyPanoDuration(supabase, panoId, days, forever, { force = false } = {}) {
  if (!panoId) return null;
  if (!force && !forever && days <= 1) return null;
  const { error } = await supabase.rpc('set_pano_expiry', {
    p_pano_id: panoId,
    p_days: forever || days <= 1 ? null : days,
    p_forever: Boolean(forever),
  });
  return error || null;
}

export default function AdminPanoDuration({ days, forever, onChange }) {
  const set = (next) => onChange({ days: Math.min(MAX_PANO_DAYS, Math.max(1, next)), forever: false });
  const step = 'h-10 min-w-10 rounded-xl px-3 font-black text-sm transition-colors bg-gray-100 hover:bg-gray-200 dark:bg-white/10 dark:hover:bg-white/20 disabled:opacity-40';

  return (
    <div className="rounded-2xl border border-red-200 bg-red-50/60 p-5 dark:border-red-500/20 dark:bg-red-500/5">
      <p className="text-[10px] font-black uppercase tracking-widest text-red-700 dark:text-red-300">Admin · Panoda kalma süresi</p>
      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Normal panolar akışta 1 gün kalır. Bu panonun ne kadar kalacağını sen seç.</p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" className={step} disabled={forever || days <= 1} onClick={() => set(days - 1)} aria-label="Bir gün azalt">−</button>
        <div className="min-w-[7.5rem] rounded-xl border border-black/5 bg-white px-4 py-2 text-center font-black dark:border-white/10 dark:bg-black/40 dark:text-white">
          {panoDurationLabel(days, forever)}
        </div>
        <button type="button" className={step} disabled={forever} onClick={() => set(days + 1)} aria-label="Bir gün artır">+</button>
        <button type="button" className={step} disabled={forever} onClick={() => set(days + 7)}>+7</button>
        <button type="button" className={step} disabled={forever} onClick={() => set(days + 30)}>+30</button>
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm font-bold dark:text-white">
          <input
            type="checkbox"
            checked={forever}
            onChange={(e) => onChange({ days, forever: e.target.checked })}
            className="h-5 w-5 accent-red-600"
          />
          Süresiz
        </label>
      </div>
    </div>
  );
}
