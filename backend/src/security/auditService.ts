import crypto from 'crypto';
import { query } from '../config/database';

export const GENESIS_PREV_HASH = '0'.repeat(64);

export interface AuditLogRow {
  id: string;
  ts: string | Date;
  actor_type: 'user' | 'agent' | 'system';
  actor_id: string;
  run_id: string | null;
  event_type: string;
  payload_json: Record<string, unknown>;
  prev_hash: string;
  hash: string;
}

export interface AppendAuditInput {
  actorType: 'user' | 'agent' | 'system';
  actorId: string;
  runId?: string | null;
  eventType: string;
  payload?: Record<string, unknown>;
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortKeysDeep((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function computeAuditHash(params: {
  ts: string;
  actorType: string;
  actorId: string;
  runId: string | null;
  eventType: string;
  payload: Record<string, unknown>;
  prevHash: string;
}): string {
  const canonical = JSON.stringify({
    ts: params.ts,
    actor_type: params.actorType,
    actor_id: params.actorId,
    run_id: params.runId,
    event_type: params.eventType,
    payload_json: sortKeysDeep(params.payload),
    prev_hash: params.prevHash,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

// Serialize audit writes in-process so prev_hash + ts remain strictly ordered
let writeQueue: Promise<unknown> = Promise.resolve();

export function appendAuditEvent(input: AppendAuditInput): Promise<AuditLogRow> {
  const task = writeQueue.then(async () => {
    const lastRes = await query<{ hash: string; ts: string | Date }>(
      `SELECT hash, ts FROM audit_log ORDER BY ts DESC, id DESC LIMIT 1`
    );

    const prevHash =
      lastRes.rowCount && lastRes.rowCount > 0 ? lastRes.rows[0].hash : GENESIS_PREV_HASH;
    const lastTsMs =
      lastRes.rowCount && lastRes.rowCount > 0 ? new Date(lastRes.rows[0].ts).getTime() : 0;

    const nowMs = Date.now();
    const tsIso = new Date(nowMs <= lastTsMs ? lastTsMs + 1 : nowMs).toISOString();
    const payload = input.payload ?? {};
    const runId = input.runId ?? null;

    const hash = computeAuditHash({
      ts: tsIso,
      actorType: input.actorType,
      actorId: input.actorId,
      runId,
      eventType: input.eventType,
      payload,
      prevHash,
    });

    const inserted = await query<AuditLogRow>(
      `INSERT INTO audit_log (ts, actor_type, actor_id, run_id, event_type, payload_json, prev_hash, hash)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
       RETURNING id, ts, actor_type, actor_id, run_id, event_type, payload_json, prev_hash, hash`,
      [tsIso, input.actorType, input.actorId, runId, input.eventType, JSON.stringify(payload), prevHash, hash]
    );

    return (
      inserted.rows[0] ?? {
        id: 'mock-audit-id',
        ts: tsIso,
        actor_type: input.actorType,
        actor_id: input.actorId,
        run_id: runId,
        event_type: input.eventType,
        payload_json: payload,
        prev_hash: prevHash,
        hash,
      }
    );
  });

  writeQueue = task.catch(() => undefined);
  return task;
}

export async function listAuditEvents(filters: {
  runId?: string;
  eventType?: string;
  actorId?: string;
  search?: string;
  limit?: number;
}): Promise<AuditLogRow[]> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters.runId) {
    params.push(filters.runId);
    conditions.push(`run_id = $${params.length}`);
  }
  if (filters.eventType) {
    params.push(filters.eventType);
    conditions.push(`event_type = $${params.length}`);
  }
  if (filters.actorId) {
    params.push(filters.actorId);
    conditions.push(`actor_id = $${params.length}`);
  }
  if (filters.search) {
    params.push(`%${filters.search}%`);
    conditions.push(
      `(event_type ILIKE $${params.length} OR actor_id ILIKE $${params.length} OR payload_json::text ILIKE $${params.length})`
    );
  }

  const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500);
  params.push(limit);

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const result = await query<AuditLogRow>(
    `SELECT id, ts, actor_type, actor_id, run_id, event_type, payload_json, prev_hash, hash
     FROM audit_log
     ${whereClause}
     ORDER BY ts DESC, id DESC
     LIMIT $${params.length}`,
    params
  );

  return result.rows;
}

export async function verifyAuditChain(): Promise<{
  valid: boolean;
  totalEntries: number;
  brokenAtId?: string;
  reason?: string;
}> {
  const res = await query<AuditLogRow>(
    `SELECT id, ts, actor_type, actor_id, run_id, event_type, payload_json, prev_hash, hash
     FROM audit_log
     ORDER BY ts ASC, id ASC`
  );

  const rows = res.rows;
  let expectedPrevHash = GENESIS_PREV_HASH;

  for (const row of rows) {
    if (row.prev_hash !== expectedPrevHash) {
      return {
        valid: false,
        totalEntries: rows.length,
        brokenAtId: row.id,
        reason: `Chain break: expected prev_hash ${expectedPrevHash}, got ${row.prev_hash}`,
      };
    }

    const expectedHash = computeAuditHash({
      ts: new Date(row.ts).toISOString(),
      actorType: row.actor_type,
      actorId: row.actor_id,
      runId: row.run_id ?? null,
      eventType: row.event_type,
      payload: row.payload_json ?? {},
      prevHash: row.prev_hash,
    });

    if (row.hash !== expectedHash) {
      return {
        valid: false,
        totalEntries: rows.length,
        brokenAtId: row.id,
        reason: `Hash mismatch at entry ${row.id}: record payload or metadata may have been tampered with`,
      };
    }

    expectedPrevHash = row.hash;
  }

  return {
    valid: true,
    totalEntries: rows.length,
  };
}

function escapeCsvCell(val: unknown): string {
  const raw = val === null || val === undefined ? '' : String(val);
  // Neutralize spreadsheet formula prefixes
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function exportAuditCsv(filters: {
  runId?: string;
  eventType?: string;
}): Promise<string> {
  const rows = await listAuditEvents({ ...filters, limit: 500 });
  const header = ['id', 'timestamp', 'actor_type', 'actor_id', 'run_id', 'event_type', 'prev_hash', 'hash', 'payload'].join(',');
  const lines = rows.map((r) =>
    [
      escapeCsvCell(r.id),
      escapeCsvCell(new Date(r.ts).toISOString()),
      escapeCsvCell(r.actor_type),
      escapeCsvCell(r.actor_id),
      escapeCsvCell(r.run_id ?? ''),
      escapeCsvCell(r.event_type),
      escapeCsvCell(r.prev_hash),
      escapeCsvCell(r.hash),
      escapeCsvCell(JSON.stringify(r.payload_json ?? {})),
    ].join(',')
  );

  return [header, ...lines].join('\n');
}
