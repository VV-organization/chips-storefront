import { resolveReferences } from '@/lib/catalog-server';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const game = params.get('game');
  const ids = [...new Set(params.getAll('id'))];
  if (
    (game !== 'cs2' && game !== 'rust' && game !== 'tf2') ||
    !ids.length ||
    ids.length > 50 ||
    ids.some((id) => !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id))
  ) {
    return Response.json({ items: [] }, { status: 400 });
  }
  try {
    return Response.json(
      { items: await resolveReferences(game, ids) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return Response.json({ message: 'Предмет не загрузился' }, { status: 503 });
  }
}
