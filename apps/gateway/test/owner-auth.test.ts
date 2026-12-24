import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import * as argon2 from "argon2";
import { buildApp } from "../src/app.js";
import { hashToken } from "../src/auth.js";
import { openDatabase } from "../src/db.js";

const cleanupPaths: string[] = [];

async function createDatabase() {
  const directory = await mkdtemp(join(tmpdir(), "smth-nice-owner-auth-"));
  cleanupPaths.push(directory);
  return openDatabase(join(directory, "gateway.db"));
}

afterEach(async () => {
  await Promise.all(cleanupPaths.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("owner authentication", () => {
  it("logs in, returns /owner/me, and logs out", async () => {
    const db = await createDatabase();
    const ownerId = randomUUID();
    db.prepare(`
      INSERT INTO owners (id, name, username, password_hash)
      VALUES (?, ?, ?, ?)
    `).run(ownerId, "Test Owner", "test.owner", await argon2.hash("strong-password"));

    const app = buildApp(db, { logger: false });
    const login = await app.inject({
      method: "POST",
      url: "/api/v1/owner/auth/login",
      payload: { username: "TEST.OWNER", password: "strong-password" },
    });

    expect(login.statusCode).toBe(200);
    expect(login.json()).toEqual({
      id: ownerId,
      username: "test.owner",
      name: "Test Owner",
    });
    const setCookie = login.headers["set-cookie"];
    const cookie = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    expect(cookie).toMatch(/^owner_session=[A-Za-z0-9_-]{43};/);
    expect(cookie).toContain("Path=/api/v1/owner");
    const token = cookie?.split(";")[0]?.slice("owner_session=".length);
    expect(db.prepare("SELECT token_hash FROM owner_sessions").get())
      .toEqual({ token_hash: hashToken(token ?? "") });

    const me = await app.inject({
      method: "GET",
      url: "/api/v1/owner/me",
      headers: { cookie: cookie?.split(";")[0] ?? "" },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual(login.json());

    const logout = await app.inject({
      method: "POST",
      url: "/api/v1/owner/auth/logout",
      headers: { cookie: cookie?.split(";")[0] ?? "" },
    });
    expect(logout.statusCode).toBe(200);
    expect((await app.inject({
      method: "GET",
      url: "/api/v1/owner/me",
      headers: { cookie: cookie?.split(";")[0] ?? "" },
    })).statusCode).toBe(401);
    await app.close();
  });

  it("locks the owner after five wrong passwords", async () => {
    const db = await createDatabase();
    const ownerId = randomUUID();
    db.prepare(`
      INSERT INTO owners (id, name, username, password_hash)
      VALUES (?, ?, ?, ?)
    `).run(ownerId, "Test Owner", "test.owner", await argon2.hash("strong-password"));

    const app = buildApp(db, { logger: false });
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/owner/auth/login",
        payload: { username: "test.owner", password: "wrong-password" },
      });
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({
        error: { code: "INVALID_CREDENTIALS", message: "Invalid username or password" },
      });
    }

    const owner = db.prepare(
      "SELECT failed_login_count, locked_until FROM owners WHERE id = ?",
    ).get(ownerId) as { failed_login_count: number; locked_until: string | null };
    expect(owner.failed_login_count).toBe(5);
    expect(Date.parse(owner.locked_until ?? "")).toBeGreaterThan(Date.now());

    const correctPasswordWhileLocked = await app.inject({
      method: "POST",
      url: "/api/v1/owner/auth/login",
      payload: { username: "test.owner", password: "strong-password" },
    });
    expect(correctPasswordWhileLocked.statusCode).toBe(401);
    expect(correctPasswordWhileLocked.json()).toEqual({
      error: { code: "INVALID_CREDENTIALS", message: "Invalid username or password" },
    });
    await app.close();
  });

  it("rejects tenant cookies on owner routes and owner cookies on tenant routes", async () => {
    const db = await createDatabase();
    const tenantId = randomUUID();
    const ownerId = randomUUID();
    const tenantToken = "valid-tenant-session";
    const ownerToken = "valid-owner-session";
    db.prepare(`
      INSERT INTO tenants (id, name, username, password_hash)
      VALUES (?, ?, ?, ?)
    `).run(tenantId, "Test Tenant", "test.tenant", "unused-test-hash");
    db.prepare(`
      INSERT INTO owners (id, name, username, password_hash)
      VALUES (?, ?, ?, ?)
    `).run(ownerId, "Test Owner", "test.owner", "unused-test-hash");
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    db.prepare(`
      INSERT INTO sessions (id, tenant_id, token_hash, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(randomUUID(), tenantId, hashToken(tenantToken), expiresAt);
    db.prepare(`
      INSERT INTO owner_sessions (id, owner_id, token_hash, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(randomUUID(), ownerId, hashToken(ownerToken), expiresAt);

    const app = buildApp(db, { logger: false });
    const tenantCookieOnOwnerRoute = await app.inject({
      method: "GET",
      url: "/api/v1/owner/me",
      headers: { cookie: `tenant_session=${tenantToken}` },
    });
    expect(tenantCookieOnOwnerRoute.statusCode).toBe(401);

    for (const url of [
      "/api/v1/me",
      "/api/v1/notices",
      "/api/v1/rent",
      "/api/v1/maintenance",
    ]) {
      const response = await app.inject({
        method: "GET",
        url,
        headers: { cookie: `owner_session=${ownerToken}` },
      });
      expect(response.statusCode).toBe(401);
    }
    const maintenancePost = await app.inject({
      method: "POST",
      url: "/api/v1/maintenance",
      headers: { cookie: `owner_session=${ownerToken}` },
      payload: { body: "Leak" },
    });
    expect(maintenancePost.statusCode).toBe(401);
    await app.close();
  });
});
