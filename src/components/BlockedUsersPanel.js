'use client';

import Link from 'next/link';
import { useBlocks } from '@/lib/blocks';

// Ayarlar > Engellenen kullanıcılar
export default function BlockedUsersPanel() {
  const { ready, blockedList, unblockUser } = useBlocks();

  return (
    <div className="bg-white dark:bg-[#0f0f0f] border border-gray-100 dark:border-white/5 rounded-[2rem] p-8 shadow-xl shadow-black/5">
      <h2 className="font-black uppercase tracking-widest text-xs mb-1 dark:text-white">Engellenen kullanıcılar</h2>
      <p className="text-xs text-gray-500 mb-5">
        Engellediğin kişilerin yorumlarını, panolarını ve alıntılarını görmezsin. Seni takip edemez, içeriklerine yorum yapamaz ve sana bildirim gönderemez.
      </p>
      {!ready ? (
        <p className="text-xs text-gray-400">Yükleniyor...</p>
      ) : blockedList.length === 0 ? (
        <p className="text-xs text-gray-400">Kimseyi engellemedin.</p>
      ) : (
        <ul className="space-y-2">
          {blockedList.map((u) => (
            <li key={u.user_id} className="flex items-center gap-3 rounded-2xl bg-gray-50 p-3 dark:bg-white/5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-200 text-xs font-black text-gray-500 dark:bg-white/10">
                {u.avatar_url ? <img src={u.avatar_url} alt="" className="h-full w-full object-cover" /> : (u.username || '?')[0].toUpperCase()}
              </span>
              <Link href={`/yazar/${encodeURIComponent(u.username || '')}`} className="flex-1 truncate text-sm font-bold dark:text-white hover:text-red-600">
                @{u.username || 'kullanıcı'}
              </Link>
              <button
                type="button"
                onClick={() => unblockUser(u.user_id, u.username)}
                className="rounded-full bg-gray-900 px-4 py-2 text-[10px] font-black uppercase text-white dark:bg-white dark:text-black"
              >
                Engeli kaldır
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
