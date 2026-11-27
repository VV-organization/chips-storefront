import { Inject, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../common/database/database.service';

@Injectable()
export class FavoritesService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async list(ownerId: string) {
    const result = await this.database.query<{ids: string[]}>(
      'SELECT ids FROM user_favorites WHERE user_id = $1', [ownerId],
    );
    return { ownerId, ids: result.rows[0]?.ids ?? [] };
  }

  async merge(ownerId: string, ids: string[]) {
    // The upsert serializes concurrent edits to this account. First occurrence wins
    // across both lists, including IDs that currently have no catalog entry.
    const result = await this.database.query<{ids: string[]}>(
      `INSERT INTO user_favorites(user_id, ids) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET ids = ARRAY(
         SELECT item FROM unnest(user_favorites.ids || excluded.ids) WITH ORDINALITY AS merged(item, position)
         GROUP BY item ORDER BY min(position)
       ) RETURNING ids`, [ownerId, [...new Set(ids)]],
    );
    const row = result.rows[0];
    if (!row) throw new Error('Favorites write returned no row');
    return { ownerId, ids: row.ids };
  }

  async setItem(ownerId: string, id: string, saved: boolean) {
    if (saved) return this.merge(ownerId, [id]);
    const result = await this.database.query<{ids: string[]}>(
      'UPDATE user_favorites SET ids = array_remove(ids, $2) WHERE user_id = $1 RETURNING ids',
      [ownerId, id],
    );
    return { ownerId, ids: result.rows[0]?.ids ?? [] };
  }
}
