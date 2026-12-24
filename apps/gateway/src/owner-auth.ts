import * as argon2 from "argon2";
import { randomBytes, randomUUID } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { DatabaseConnection } from "./db.js";
import { hashToken, readCookie } from "./auth.js";

export const OWNER_COOKIE = "owner_session";
const MAX_FAILED_LOGINS = 5;
const LOCK_MS = 15 * 60 * 1000;
const SESSION_MS = 12 * 60 * 60 * 1000;
const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=65536,t=3,p=4$7R+NndfY8SzYEjEb+/nY1A$7EggcVENr9tATtoprshwDoUpwNGDV6cerDNuQ6gc4+w";

export interface OwnerIdentity {
  id: string;
  username: string;
  name: string;
}

interface OwnerRow extends OwnerIdentity {
  password_hash: string;
  active: number;
  failed_login_count: number;
  locked_until: string | null;
}

export function buildOwnerCookie(value: string, maxAge: number): string {
  const secure = process.env.COOKIE_SECURE?.trim().toLowerCase() === "true";
  const secureFlag = secure ? "; Secure" : "";

  return `${OWNER_COOKIE}=${encodeURIComponent(value)}; HttpOnly${secureFlag}; SameSite=Strict; Path=/api/v1/owner; Max-Age=${maxAge}`;
}

function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.header("set-cookie", buildOwnerCookie(token, Math.floor(SESSION_MS / 1000)));
}

export async function loginOwner(
  db: DatabaseConnection,
  username: string,
  password: string,
  reply: FastifyReply,
): Promise<OwnerIdentity | null> {
  const normalizedUsername = username.trim().toLowerCase();
  const row = db.prepare(`
    SELECT id, username, name, password_hash, active, failed_login_count, locked_until
    FROM owners
    WHERE lower(username) = ?
  `).get(normalizedUsername) as OwnerRow | undefined;

  if (!row) {
    try {
      await argon2.verify(DUMMY_PASSWORD_HASH, password);
    } catch {
      // Keep unknown-user and invalid-password paths indistinguishable.
    }
    return null;
  }

  if (row.active !== 1) return null;
  if (row.locked_until && Date.parse(row.locked_until) > Date.now()) return null;

  let passwordMatches = false;
  try {
    passwordMatches = await argon2.verify(row.password_hash, password);
  } catch {
    passwordMatches = false;
  }

  if (!passwordMatches) {
    const now = new Date();
    const nowIso = now.toISOString();
    const lockUntil = new Date(now.getTime() + LOCK_MS).toISOString();

    db.prepare(`
      UPDATE owners
      SET failed_login_count = CASE
            WHEN locked_until IS NOT NULL AND locked_until <= @now THEN 1
            ELSE failed_login_count + 1
          END,
          locked_until = CASE
            WHEN (CASE
              WHEN locked_until IS NOT NULL AND locked_until <= @now THEN 1
              ELSE failed_login_count + 1
            END) >= @maxFailedLogins THEN @lockUntil
            ELSE NULL
          END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = @id
    `).run({
      now: nowIso,
      maxFailedLogins: MAX_FAILED_LOGINS,
      lockUntil,
      id: row.id,
    });

    return null;
  }

  db.prepare(`
    UPDATE owners
    SET failed_login_count = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(row.id);

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_MS).toISOString();
  db.prepare(`
    INSERT INTO owner_sessions (id, owner_id, token_hash, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(randomUUID(), row.id, hashToken(token), expiresAt);

  setSessionCookie(reply, token);
  return { id: row.id, username: row.username, name: row.name };
}

export async function getOwnerFromRequest(
  db: DatabaseConnection,
  request: FastifyRequest,
): Promise<OwnerIdentity | null> {
  const token = readCookie(request, OWNER_COOKIE);
  if (!token) return null;

  const row = db.prepare(`
    SELECT s.expires_at, s.revoked_at, o.id, o.username, o.name, o.active
    FROM owner_sessions s
    JOIN owners o ON o.id = s.owner_id
    WHERE s.token_hash = ?
  `).get(hashToken(token)) as {
    expires_at: string;
    revoked_at: string | null;
    id: string;
    username: string;
    name: string;
    active: number;
  } | undefined;

  if (!row || row.revoked_at || row.active !== 1) return null;
  if (Date.parse(row.expires_at) <= Date.now()) return null;

  return { id: row.id, username: row.username, name: row.name };
}

export async function revokeOwnerSession(
  db: DatabaseConnection,
  request: FastifyRequest,
): Promise<void> {
  const token = readCookie(request, OWNER_COOKIE);
  if (!token) return;

  db.prepare(`
    UPDATE owner_sessions
    SET revoked_at = CURRENT_TIMESTAMP
    WHERE token_hash = ? AND revoked_at IS NULL
  `).run(hashToken(token));
}
