import LeaderboardClient from './LeaderboardClient';
import { getLeaderboard } from '@/lib/serverData';

export const metadata = {
  title: 'Liderlik Tablosu | KitapLab',
  description: 'Haftanın ve ayın en çok okunan kitapları, en çok yazan yazarları.',
};

export default async function SiralamaPage() {
  const initial = await getLeaderboard();
  return <LeaderboardClient initial={initial} />;
}
