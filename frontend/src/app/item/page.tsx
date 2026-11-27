import { ReferenceItem } from '@/components/reference-item';
import { gameId } from '@/lib/games';
export const metadata = { title: 'Предмет из каталога' };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ game?: string; id?: string }>;
}) {
  const { game, id } = await searchParams;
  return <ReferenceItem game={gameId(game)} id={id ?? ''} />;
}
