'use client';

import NavIcon from '@/components/NavIcon';

const TAB_META = {
  eserler: { label: 'Eserler', icon: 'books' },
  taslaklar: { label: 'Taslaklar', icon: 'write' },
  panolar: { label: 'Panolar', icon: 'pin' },
  'alıntılar': { label: 'Alıntılar', icon: 'quote' },
  rozetler: { label: 'Rozetler', icon: 'star' },
  kupalar: { label: 'Kupalar', icon: 'ranking' },
  'hakkında': { label: 'Hakkında', icon: 'user' },
};

// Profil sekmeleri: hiçbir ekran genişliğinde üst üste binmez,
// sığmazsa yatay kaydırılır.
export default function ProfileTabs({ tabs, active, onChange }) {
  return (
    <div data-kl className="mb-6 md:mb-8">
      <div
        role="tablist"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-hide md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
      >
        {tabs.map((tab) => {
          const meta = TAB_META[tab] || { label: tab, icon: 'category' };
          const isActive = active === tab;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(tab)}
              className={`kl-press inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 py-2.5 text-sm font-semibold transition-colors ${
                isActive
                  ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900 dark:bg-white/[0.06] dark:text-gray-300 dark:hover:bg-white/10 dark:hover:text-white'
              }`}
            >
              <NavIcon name={meta.icon} className="h-4 w-4" strokeWidth={isActive ? 2.2 : 1.8} />
              {meta.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
