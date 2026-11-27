import { Inject, Injectable, OnModuleDestroy, ServiceUnavailableException } from "@nestjs/common";
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";

import type { DatabaseConnectionOptions } from "./database.config";
import { DATABASE_CONNECTION_OPTIONS } from "./database.tokens";

function decodeMoney<Row extends QueryResultRow>(result: QueryResult<Row>): QueryResult<Row> {
  const amounts = result.fields.filter(field => field.dataTypeID === 20 && field.name.endsWith("_minor"));
  for (const row of result.rows) {
    const record: Record<string, unknown> = row;
    for (const { name } of amounts) {
      if (record[name] == null) continue;
      const value = Number(record[name]);
      if (!Number.isSafeInteger(value)) throw new RangeError("DATABASE_MONEY_OVERFLOW");
      record[name] = value;
    }
  }
  return result;
}

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: Pool | null;

  constructor(@Inject(DATABASE_CONNECTION_OPTIONS) options: DatabaseConnectionOptions) {
    this.pool = options.enabled ? new Pool({ connectionString: options.databaseUrl }) : null;
  }

  isConfigured(): boolean {
    return this.pool !== null;
  }

  async query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values: readonly unknown[] = [],
  ): Promise<QueryResult<Row>> {
    if (this.pool === null) {
      throw new ServiceUnavailableException("Database is not configured");
    }
    return this.pool.query<Row>(text, [...values]).then(decodeMoney);
  }

  async transaction<T>(
    work: (client: { query: <Row extends QueryResultRow = QueryResultRow>(text: string, values?: readonly unknown[]) => Promise<QueryResult<Row>> }) => Promise<T>,
  ): Promise<T> {
    if (this.pool === null) {
      throw new ServiceUnavailableException("Database is not configured");
    }
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work({
        query: <Row extends QueryResultRow = QueryResultRow>(text: string, values: readonly unknown[] = []) => client.query<Row>(text, [...values]).then(decodeMoney),
      });
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool?.end();
  }
}
