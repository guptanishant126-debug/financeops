import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { env } from './env';

function resolveSslOption(connectionString: string) {
  if (!connectionString) return false;
  const lower = connectionString.toLowerCase();
  if (lower.includes('sslmode=disable')) {
    return false;
  }
  const isLocal =
    lower.includes('localhost') ||
    lower.includes('127.0.0.1') ||
    lower.includes('::1');
  if (isLocal && !lower.includes('sslmode=require')) {
    return false;
  }
  return { rejectUnauthorized: false };
}

let poolInstance: Pool | null = null;

function validatePostgresUrl(name: string, url: string): void {
  if (!url) {
    throw new Error(`${name} is not configured in backend environment.`);
  }
  if (!url.startsWith('postgres://') && !url.startsWith('postgresql://')) {
    throw new Error(
      `${name} must be a PostgreSQL connection string (postgresql://...), not an HTTP URL.`
    );
  }
}

export function getPool(): Pool {
  if (!poolInstance) {
    validatePostgresUrl('DATABASE_URL', env.DATABASE_URL);
    poolInstance = new Pool({
      connectionString: env.DATABASE_URL,
      ssl: resolveSslOption(env.DATABASE_URL),
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
  }
  return poolInstance;
}

export function createDirectPool(): Pool {
  const conn = env.DIRECT_URL || env.DATABASE_URL;
  validatePostgresUrl(env.DIRECT_URL ? 'DIRECT_URL' : 'DATABASE_URL', conn);
  return new Pool({
    connectionString: conn,
    ssl: resolveSslOption(conn),
    max: 3,
    connectionTimeoutMillis: 10000,
  });
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  return getPool().query<T>(text, params);
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function checkDatabaseHealth(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const start = Date.now();
  try {
    if (!env.DATABASE_URL) {
      return { ok: false, latencyMs: 0, error: 'DATABASE_URL not configured' };
    }
    await getPool().query('SELECT 1');
    return { ok: true, latencyMs: Date.now() - start };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Unknown database error',
    };
  }
}

export async function closePool(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}
