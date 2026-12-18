import bcrypt from 'bcrypt';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Ensure test environment before importing app
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-jwt-secret-key-at-least-32-chars';
process.env.FRONTEND_URL = 'http://localhost:5173';

interface MockUserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: 'requester' | 'approver' | 'admin';
  created_at: string;
}

const mockUsers: MockUserRow[] = [];

vi.mock('../src/config/database', () => {
  return {
    query: vi.fn(async (text: string, params: unknown[] = []) => {
      if (text.includes('SELECT id FROM users WHERE email = $1')) {
        const found = mockUsers.filter((u) => u.email === params[0]);
        return { rows: found.map((u) => ({ id: u.id })), rowCount: found.length };
      }
      if (text.includes('INSERT INTO users')) {
        const [name, email, password_hash] = params as [string, string, string];
        const row: MockUserRow = {
          id: `00000000-0000-4000-8000-${String(mockUsers.length + 1).padStart(12, '0')}`,
          name,
          email,
          password_hash,
          role: 'requester',
          created_at: new Date().toISOString(),
        };
        mockUsers.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (text.includes('FROM users') && text.includes('WHERE email = $1')) {
        const found = mockUsers.filter((u) => u.email === params[0]);
        return { rows: found, rowCount: found.length };
      }
      if (text.includes('FROM users') && text.includes('WHERE id = $1')) {
        const found = mockUsers.filter((u) => u.id === params[0]);
        return { rows: found, rowCount: found.length };
      }
      if (text.includes('FROM users') && text.includes('ORDER BY created_at ASC')) {
        return { rows: mockUsers, rowCount: mockUsers.length };
      }
      return { rows: [], rowCount: 0 };
    }),
    checkDatabaseHealth: vi.fn(async () => ({ ok: true, latencyMs: 4 })),
    closePool: vi.fn(async () => {}),
  };
});

import { createApp } from '../src/app';
import { assertSeparationOfDuties } from '../src/middleware/rbac';

const app = createApp();

describe('Phase 1: Auth, JWT Middleware, RBAC & Health', () => {
  beforeAll(async () => {
    const adminHash = await bcrypt.hash('AdminPass!2026', 10);
    mockUsers.push({
      id: '11111111-1111-4111-8111-111111111103',
      name: 'Elena Rostova',
      email: 'admin@financeops.local',
      password_hash: adminHash,
      role: 'admin',
      created_at: new Date().toISOString(),
    });
  });

  beforeEach(() => {
    // Keep seeded admin, clear dynamically registered users
    mockUsers.splice(1);
  });

  it('GET /health returns healthy status without exposing secrets', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('healthy');
    expect(res.body.database.connected).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain('JWT_SECRET');
  });

  it('POST /auth/register creates a requester user and returns JWT', async () => {
    const res = await request(app).post('/auth/register').send({
      name: 'Alice Tester',
      email: 'alice@example.com',
      password: 'StrongPassword!1',
    });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeTypeOf('string');
    expect(res.body.user.email).toBe('alice@example.com');
    expect(res.body.user.role).toBe('requester');
    expect(res.body.user.password_hash).toBeUndefined();
  });

  it('POST /auth/register rejects duplicate email with 409', async () => {
    await request(app).post('/auth/register').send({
      name: 'Bob',
      email: 'bob@example.com',
      password: 'StrongPassword!1',
    });

    const dup = await request(app).post('/auth/register').send({
      name: 'Bob Again',
      email: 'bob@example.com',
      password: 'StrongPassword!1',
    });

    expect(dup.status).toBe(409);
  });

  it('POST /auth/register validates input with Zod', async () => {
    const res = await request(app).post('/auth/register').send({
      name: 'A',
      email: 'not-an-email',
      password: '123',
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Validation failed');
  });

  it('POST /auth/login authenticates valid credentials and rejects wrong password', async () => {
    await request(app).post('/auth/register').send({
      name: 'Carol',
      email: 'carol@example.com',
      password: 'StrongPassword!1',
    });

    const bad = await request(app).post('/auth/login').send({
      email: 'carol@example.com',
      password: 'WrongPassword!',
    });
    expect(bad.status).toBe(401);

    const ok = await request(app).post('/auth/login').send({
      email: 'carol@example.com',
      password: 'StrongPassword!1',
    });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTypeOf('string');
    expect(ok.body.user.email).toBe('carol@example.com');
  });

  it('GET /auth/me requires valid JWT and returns current user', async () => {
    const unauth = await request(app).get('/auth/me');
    expect(unauth.status).toBe(401);

    const reg = await request(app).post('/auth/register').send({
      name: 'Dave',
      email: 'dave@example.com',
      password: 'StrongPassword!1',
    });

    const me = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${reg.body.token}`);

    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('dave@example.com');
  });

  it('RBAC blocks requester from admin-only /auth/users and allows admin', async () => {
    const reg = await request(app).post('/auth/register').send({
      name: 'Requester User',
      email: 'req@example.com',
      password: 'StrongPassword!1',
    });

    const forbidden = await request(app)
      .get('/auth/users')
      .set('Authorization', `Bearer ${reg.body.token}`);
    expect(forbidden.status).toBe(403);

    const adminLogin = await request(app).post('/auth/login').send({
      email: 'admin@financeops.local',
      password: 'AdminPass!2026',
    });
    expect(adminLogin.status).toBe(200);

    const allowed = await request(app)
      .get('/auth/users')
      .set('Authorization', `Bearer ${adminLogin.body.token}`);
    expect(allowed.status).toBe(200);
    expect(Array.isArray(allowed.body.users)).toBe(true);
  });

  it('assertSeparationOfDuties prevents self-approval', () => {
    expect(assertSeparationOfDuties('user-1', 'user-1')).toBe(false);
    expect(assertSeparationOfDuties('user-1', 'user-2')).toBe(true);
  });
});
