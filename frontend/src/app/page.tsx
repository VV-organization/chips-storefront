import { Home } from '@/components/home';
import { loadCuratedCatalog } from '@/lib/catalog-server';
export default async function Page() {
  return <Home catalog={await loadCuratedCatalog()} />;
}
