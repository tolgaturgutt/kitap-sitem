import CategoryClient from './CategoryClient';
import { getCategoryData } from '@/lib/serverData';

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const data = await getCategoryData(slug);
  if (!data?.category) return { title: 'Kategori | KitapLab' };
  return {
    title: `${data.category.name} kitapları | KitapLab`,
    description: `KitapLab'daki ${data.category.name} hikayelerini keşfet.`,
  };
}

export default async function CategoryPage({ params }) {
  const { slug } = await params;
  const initialData = await getCategoryData(slug);
  return <CategoryClient key={slug} slug={slug} initialData={initialData} />;
}
