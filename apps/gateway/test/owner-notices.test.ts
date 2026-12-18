import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { hashToken } from "../src/auth.js";
import { openDatabase } from "../src/db.js";

const cleanupPaths: string[] = [];

async function createNoticesFixture() {
  const directory = await mkdtemp(join(tmpdir(), "smth-nice-owner-notices-"));
  cleanupPaths.push(directory);
  const db = await openDatabase(join(directory, "gateway.db"));
  const ownerId = randomUUID();
  const tenantId = randomUUID();
  const ownerToken = "owner-notices-test-session";
  const tenantToken = "tenant-notices-test-session";
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO owners (id, name, username, password_hash)
    VALUES (?, ?, ?, ?)
  `).run(ownerId, "Test Owner", "test.owner", "unused-test-hash");
  db.prepare(`
    INSERT INTO tenants (id, name, username, password_hash)
    VALUES (?, ?, ?, ?)
  `).run(tenantId, "Test Tenant", "test.tenant", "unused-test-hash");
  db.prepare(`
    INSERT INTO owner_sessions (id, owner_id, token_hash, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(randomUUID(), ownerId, hashToken(ownerToken), expiresAt);
  db.prepare(`
    INSERT INTO sessions (id, tenant_id, token_hash, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(randomUUID(), tenantId, hashToken(tenantToken), expiresAt);

  return { db, ownerToken, tenantToken };
}

afterEach(async () => {
  await Promise.all(cleanupPaths.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("owner notice routes", () => {
  it("requires an owner session on create, list, and delete", async () => {
    const { db } = await createNoticesFixture();
    const app = buildApp(db, { logger: false });

    const responses = await Promise.all([
      app.inject({
        method: "POST",
        url: "/api/v1/owner/notices",
        payload: { title: "Notice", body: "Details" },
      }),
      app.inject({ method: "GET", url: "/api/v1/owner/notices" }),
      app.inject({ method: "DELETE", url: `/api/v1/owner/notices/${randomUUID()}` }),
    ]);

    for (const response of responses) {
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({
        error: { code: "UNAUTHENTICATED", message: "A valid owner session is required" },
      });
    }
    await app.close();
  });

  it("rejects tenant sessions on create, list, and delete", async () => {
    const { db, tenantToken } = await createNoticesFixture();
    const app = buildApp(db, { logger: false });
    const headers = { cookie: `tenant_session=${tenantToken}` };

    const responses = await Promise.all([
      app.inject({
        method: "POST",
        url: "/api/v1/owner/notices",
        headers,
        payload: { title: "Notice", body: "Details" },
      }),
      app.inject({ method: "GET", url: "/api/v1/owner/notices", headers }),
      app.inject({
        method: "DELETE",
        url: `/api/v1/owner/notices/${randomUUID()}`,
        headers,
      }),
    ]);

    for (const response of responses) {
      expect(response.statusCode).toBe(401);
      expect(response.json().error.message).toBe("A valid owner session is required");
    }
    await app.close();
  });

  it("creates a notice and makes it visible to tenant notice listing", async () => {
    const { db, ownerToken, tenantToken } = await createNoticesFixture();
    const app = buildApp(db, { logger: false });

    const created = await app.inject({
      method: "POST",
      url: "/api/v1/owner/notices",
      headers: { cookie: `owner_session=${ownerToken}` },
      payload: {
        title: "  Water outage  ",
        body: "  Water will be off from 10:00 to 12:00.  ",
        unexpected: "ignored",
        publishedAt: "2000-01-01T00:00:00.000Z",
      },
    });

    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      title: "Water outage",
      body: "Water will be off from 10:00 to 12:00.",
      expiresAt: null,
    });
    expect(Date.parse(created.json().publishedAt)).toBeGreaterThan(Date.now() - 5_000);

    const tenantList = await app.inject({
      method: "GET",
      url: "/api/v1/notices",
      headers: { cookie: `tenant_session=${tenantToken}` },
    });
    expect(tenantList.statusCode).toBe(200);
    expect(tenantList.json()).toEqual([created.json()]);
    await app.close();
  });

  it("shows expired notices to owners but not tenants", async () => {
    const { db, ownerToken, tenantToken } = await createNoticesFixture();
    const noticeId = randomUUID();
    db.prepare(`
      INSERT INTO notices (id, title, body, published_at, expires_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      noticeId,
      "Expired notice",
      "No longer current",
      new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      new Date(Date.now() - 30 * 60 * 1000).toISOString(),
    );
    const app = buildApp(db, { logger: false });

    const tenantList = await app.inject({
      method: "GET",
      url: "/api/v1/notices",
      headers: { cookie: `tenant_session=${tenantToken}` },
    });
    const ownerList = await app.inject({
      method: "GET",
      url: "/api/v1/owner/notices",
      headers: { cookie: `owner_session=${ownerToken}` },
    });

    expect(tenantList.statusCode).toBe(200);
    expect(tenantList.json()).toEqual([]);
    expect(ownerList.statusCode).toBe(200);
    expect(ownerList.json()).toHaveLength(1);
    expect(ownerList.json()[0]).toMatchObject({
      id: noticeId,
      title: "Expired notice",
      body: "No longer current",
    });
    await app.close();
  });

  it("rejects invalid create bodies and supports delete with not-found handling", async () => {
    const { db, ownerToken } = await createNoticesFixture();
    const app = buildApp(db, { logger: false });
    const headers = { cookie: `owner_session=${ownerToken}` };

    const invalid = await app.inject({
      method: "POST",
      url: "/api/v1/owner/notices",
      headers,
      payload: { title: "", body: "Details", expiresAt: "2000-01-01T00:00:00.000Z" },
    });
    expect(invalid.statusCode).toBe(400);

    const created = await app.inject({
      method: "POST",
      url: "/api/v1/owner/notices",
      headers,
      payload: { title: "Notice", body: "Details" },
    });
    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/v1/owner/notices/${created.json().id}`,
      headers,
    });
    expect(deleted.statusCode).toBe(204);

    const missing = await app.inject({
      method: "DELETE",
      url: `/api/v1/owner/notices/${created.json().id}`,
      headers,
    });
    expect(missing.statusCode).toBe(404);
    await app.close();
  });
});
