import Top100Client from './Top100Client';
import { getTop100FirstPage } from '@/lib/serverData';

export const metadata = {
  title: 'En Çok Okunan 100 Kitap | KitapLab',
  description: 'KitapLab’da en çok okunan eserler.',
};

export default async function Top100Page() {
  const initial = await getTop100FirstPage();
  return <Top100Client initial={initial} />;
}
