import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

const verifySpy = vi.hoisted(() => vi.fn());

vi.mock("argon2", async (importOriginal) => {
  const actual = await importOriginal<typeof import("argon2")>();
  return {
    ...actual,
    verify: (...args: Parameters<typeof actual.verify>) => {
      verifySpy(...args);
      return actual.verify(...args);
    },
  };
});

import * as argon2 from "argon2";
import { buildApp } from "../src/app.js";
import { buildTenantCookie, loginTenant } from "../src/auth.js";
import { openDatabase } from "../src/db.js";

const cleanupPaths: string[] = [];

afterEach(async () => {
  await Promise.all(cleanupPaths.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("tenant authentication", () => {
  it("logs in, returns /me, and logs out", async () => {
    const directory = await mkdtemp(join(tmpdir(), "smth-nice-auth-"));
    cleanupPaths.push(directory);
    const db = await openDatabase(join(directory, "gateway.db"));

    const unitId = randomUUID();
    const tenantId = randomUUID();
    db.prepare("INSERT INTO units (id, label) VALUES (?, ?)").run(unitId, "A-101");
    db.prepare(`
      INSERT INTO tenants (id, name, username, password_hash, unit_id, active)
      VALUES (?, ?, ?, ?, ?, 1)
    `).run(tenantId, "Test Tenant", "test.tenant", await argon2.hash("strong-password"), unitId);

    const app = buildApp(db, { logger: false });
    const login = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username: "test.tenant", password: "strong-password" },
    });

    expect(login.statusCode).toBe(200);
    expect(login.json()).toMatchObject({
      id: tenantId,
      username: "test.tenant",
      name: "Test Tenant",
      unit: { id: unitId, label: "A-101" },
    });

    const setCookie = login.headers["set-cookie"];
    const cookie = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    expect(cookie?.split(";")[0]).toMatch(/^tenant_session=[A-Za-z0-9_-]{43}$/);

    const me = await app.inject({
      method: "GET",
      url: "/api/v1/me",
      headers: { cookie: cookie?.split(";")[0] ?? "" },
    });
    expect(me.statusCode).toBe(200);

    const logout = await app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: { cookie: cookie?.split(";")[0] ?? "" },
    });
    expect(logout.statusCode).toBe(200);

    await app.close();
  });

  it("rejects invalid credentials", async () => {
    const directory = await mkdtemp(join(tmpdir(), "smth-nice-auth-"));
    cleanupPaths.push(directory);
    const db = await openDatabase(join(directory, "gateway.db"));
    const app = buildApp(db, { logger: false });

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username: "missing", password: "strong-password" },
    });

    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it("returns undefined for malformed cookie encoding", async () => {
    const directory = await mkdtemp(join(tmpdir(), "smth-nice-auth-"));
    cleanupPaths.push(directory);
    const db = await openDatabase(join(directory, "gateway.db"));
    const app = buildApp(db, { logger: false });

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/me",
      headers: { cookie: "tenant_session=%E0%A4%A" },
    });

    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it("performs a dummy Argon2 verification for unknown usernames", async () => {
    verifySpy.mockClear();
    const db = {
      prepare: () => ({ get: () => undefined }),
    } as unknown as import("../src/db.js").DatabaseConnection;

    try {
      await expect(
        loginTenant(db, "missing", "strong-password", {} as never),
      ).resolves.toBeNull();
      expect(verifySpy).toHaveBeenCalledOnce();
      expect(verifySpy).toHaveBeenCalledWith(expect.stringMatching(/^\$argon2id\$/), "strong-password");
    } finally {
      verifySpy.mockClear();
    }
  });

  it("resets the failure count when a lock expires", async () => {
    const directory = await mkdtemp(join(tmpdir(), "smth-nice-auth-"));
    cleanupPaths.push(directory);
    const db = await openDatabase(join(directory, "gateway.db"));
    const tenantId = randomUUID();
    db.prepare(`
      INSERT INTO tenants (id, name, username, password_hash, failed_login_count, locked_until)
      VALUES (?, ?, ?, ?, 5, ?)
    `).run(
      tenantId,
      "Test Tenant",
      "test.tenant",
      await argon2.hash("strong-password"),
      new Date(Date.now() - 60_000).toISOString(),
    );

    const app = buildApp(db, { logger: false });
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username: "test.tenant", password: "wrong-password" },
    });

    expect(response.statusCode).toBe(401);
    const tenant = db.prepare(
      "SELECT failed_login_count, locked_until FROM tenants WHERE id = ?",
    ).get(tenantId) as { failed_login_count: number; locked_until: string | null };
    expect(tenant.failed_login_count).toBe(1);
    expect(tenant.locked_until).toBeNull();
    await app.close();
  });

  it("locks the tenant after five wrong passwords", async () => {
    const directory = await mkdtemp(join(tmpdir(), "smth-nice-auth-"));
    cleanupPaths.push(directory);
    const db = await openDatabase(join(directory, "gateway.db"));
    const tenantId = randomUUID();
    db.prepare(`
      INSERT INTO tenants (id, name, username, password_hash)
      VALUES (?, ?, ?, ?)
    `).run(
      tenantId,
      "Test Tenant",
      "test.tenant",
      await argon2.hash("strong-password"),
    );

    const app = buildApp(db, { logger: false });
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { username: "test.tenant", password: "wrong-password" },
      });
      expect(response.statusCode).toBe(401);
    }

    const tenant = db.prepare(
      "SELECT failed_login_count, locked_until FROM tenants WHERE id = ?",
    ).get(tenantId) as { failed_login_count: number; locked_until: string | null };
    expect(tenant.failed_login_count).toBe(5);
    expect(tenant.locked_until).not.toBeNull();
    expect(Date.parse(tenant.locked_until ?? "")).toBeGreaterThan(Date.now());
    await app.close();
  });

  it("does not add Secure to tenant cookies when COOKIE_SECURE=false", () => {
    const previous = process.env.COOKIE_SECURE;
    process.env.COOKIE_SECURE = "false";

    try {
      const cookie = buildTenantCookie("token-value", 3600);
      expect(cookie).toContain("tenant_session=token-value");
      expect(cookie).not.toContain("Secure");
    } finally {
      if (previous === undefined) delete process.env.COOKIE_SECURE;
      else process.env.COOKIE_SECURE = previous;
    }
  });
});
