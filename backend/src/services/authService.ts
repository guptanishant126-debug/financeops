import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { query } from '../config/database';
import { env } from '../config/env';
import { HttpError } from '../middleware/errorHandler';
import { AuthTokenPayload, PublicUser, UserRecord } from '../types';

const BCRYPT_ROUNDS = 10;

function toPublicUser(row: UserRecord): PublicUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    created_at: row.created_at,
  };
}

function signAccessToken(user: PublicUser): string {
  const payload: AuthTokenPayload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
  };
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: '8h' });
}

export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: PublicUser; token: string }> {
  const normalizedEmail = input.email.trim().toLowerCase();

  const existing = await query<{ id: string }>(
    'SELECT id FROM users WHERE email = $1',
    [normalizedEmail]
  );
  if (existing.rowCount && existing.rowCount > 0) {
    throw new HttpError(409, 'An account with this email already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

  // Public self-registration always assigns the lowest-privilege role ('requester')
  const inserted = await query<UserRecord>(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, 'requester')
     RETURNING id, name, email, password_hash, role, created_at`,
    [input.name.trim(), normalizedEmail, passwordHash]
  );

  const user = toPublicUser(inserted.rows[0]);
  const token = signAccessToken(user);
  return { user, token };
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<{ user: PublicUser; token: string }> {
  const normalizedEmail = input.email.trim().toLowerCase();

  const result = await query<UserRecord>(
    `SELECT id, name, email, password_hash, role, created_at
     FROM users
     WHERE email = $1`,
    [normalizedEmail]
  );

  if (!result.rowCount || result.rowCount === 0) {
    throw new HttpError(401, 'Invalid email or password');
  }

  const userRow = result.rows[0];
  const valid = await bcrypt.compare(input.password, userRow.password_hash);
  if (!valid) {
    throw new HttpError(401, 'Invalid email or password');
  }

  const user = toPublicUser(userRow);
  const token = signAccessToken(user);
  return { user, token };
}

export async function getUserById(userId: string): Promise<PublicUser> {
  const result = await query<UserRecord>(
    `SELECT id, name, email, password_hash, role, created_at
     FROM users
     WHERE id = $1`,
    [userId]
  );

  if (!result.rowCount || result.rowCount === 0) {
    throw new HttpError(404, 'User not found');
  }

  return toPublicUser(result.rows[0]);
}

export async function listUsers(): Promise<PublicUser[]> {
  const result = await query<UserRecord>(
    `SELECT id, name, email, role, created_at
     FROM users
     ORDER BY created_at ASC`
  );
  return result.rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: r.role,
    created_at: r.created_at,
  }));
}

export async function updateUserRole(
  targetUserId: string,
  role: 'requester' | 'approver' | 'admin'
): Promise<PublicUser> {
  const result = await query<UserRecord>(
    `UPDATE users SET role = $1 WHERE id = $2
     RETURNING id, name, email, password_hash, role, created_at`,
    [role, targetUserId]
  );
  if (!result.rowCount || result.rowCount === 0) {
    throw new HttpError(404, 'User not found');
  }
  return toPublicUser(result.rows[0]);
}
