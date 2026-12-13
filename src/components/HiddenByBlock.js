'use client';

import { useState } from 'react';

// Engellenen ya da içeriği gizlenen kullanıcının yorumu yerine gösterilir.
// "Göster" ile o yorum tek seferlik açılabilir (konuşma bağlamı kopmasın).
export default function HiddenByBlock({ kind = 'blocked', children, compact = false }) {
  const [open, setOpen] = useState(false);
  if (open) return children;
  return (
    <div className={`flex items-center gap-2 rounded-xl border border-dashed border-gray-300 text-gray-500 dark:border-white/15 dark:text-gray-400 ${compact ? 'px-3 py-2 text-xs' : 'px-4 py-3 text-sm'}`}>
      <span className="flex-1">
        {kind === 'hidden' ? 'Bu kullanıcının içerikleri moderasyon nedeniyle gizlendi.' : 'Engellediğin bir kullanıcının yorumu gizlendi.'}
      </span>
      <button type="button" onClick={() => setOpen(true)} className="font-bold text-red-600 hover:underline">
        Göster
      </button>
    </div>
  );
}
