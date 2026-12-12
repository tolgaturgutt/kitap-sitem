import HomeClient from './HomeClient';
import { getHomeData } from '@/lib/serverData';

// Ana sayfa verisi sunucuda (60 sn önbellekli) hazırlanır; sayfa beklemeden açılır.
export default async function Home() {
  const initialData = await getHomeData();
  return <HomeClient initialData={initialData} />;
}
