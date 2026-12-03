import type { Catalog } from '@/lib/types';
import { homeSelection } from '@/lib/catalog';
import { Hero } from './hero';
import { BrandIntro } from './brand-intro';
import { BlindChoice } from './blind-choice';
import { Topups } from './topups';
import { Spectrum } from './spectrum';
import { HelpDesk } from './help-desk';
import { SkinCompare } from './skin-compare';
import { CategoryDossiers } from './category-dossiers';
import { ArsenalBuilder } from './arsenal-builder';
import { Converter } from './converter';

export function Home({ catalog }: { catalog: Catalog }) {
  const { products, covers } = homeSelection(catalog.products);
  return (
    <div className="home">
      <BrandIntro />
      <Hero products={covers} />
      <Topups />
      <Spectrum products={products} />
      <SkinCompare products={products} />
      <CategoryDossiers catalog={{ ...catalog, products }} />
      <BlindChoice products={products} covers={covers} />
      <ArsenalBuilder products={products} />
      <Converter />
      <HelpDesk />
    </div>
  );
}
