'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

// Admin > Kullanıcılar: 3 ve üzeri uyarı almış kullanıcılar (kademeli yaptırım için karar admin'de)
export default function AdminWarnedUsers({ onBan }) {
  const [rows, setRows] = useState(null);

  useEffect(() => {
    let cancelled = false;
    supabase.rpc('admin_list_warned_users', { p_min_count: 3 }).then(({ data, error }) => {
      if (!cancelled) setRows(error ? [] : data || []);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!rows || rows.length === 0) return null;

  return (
    <div className="rounded-3xl border border-yellow-300/60 bg-yellow-50 p-6 dark:border-yellow-500/20 dark:bg-yellow-500/5">
      <h3 className="mb-1 text-xs font-black uppercase tracking-widest text-yellow-700 dark:text-yellow-400">⚠️ 3+ uyarı alanlar</h3>
      <p className="mb-4 text-xs text-gray-500">Tekrar eden ihlaller. Gerekirse süreli ban düşünebilirsin.</p>
      <div className="flex flex-wrap gap-2">
        {rows.map((r) => (
          <div key={r.user_id} className="flex items-center gap-2 rounded-2xl bg-white px-3 py-2 text-xs shadow-sm dark:bg-black/30">
            <Link href={`/yazar/${encodeURIComponent(r.username || '')}`} className="font-black hover:text-red-600 dark:text-white">@{r.username}</Link>
            <span className="rounded-full bg-yellow-200 px-2 py-0.5 font-black text-yellow-800">{r.warning_count} uyarı</span>
            {r.is_banned ? (
              <span className="font-black text-red-600">YASAKLI</span>
            ) : (
              <button type="button" onClick={() => onBan?.({ id: r.user_id, username: r.username })} className="font-black text-red-600 hover:underline">Banla</button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
