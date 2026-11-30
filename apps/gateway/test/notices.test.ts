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
  const directory = await mkdtemp(join(tmpdir(), "smth-nice-notices-"));
  cleanupPaths.push(directory);
  const db = await openDatabase(join(directory, "gateway.db"));
  const tenantId = randomUUID();
  const noticeId = randomUUID();
  const sessionId = randomUUID();
  const token = "notices-test-session-token";
  const publishedAt = new Date(Date.now() - 60_000).toISOString();

  db.prepare(`
    INSERT INTO tenants (id, name, username, password_hash)
    VALUES (?, ?, ?, ?)
  `).run(tenantId, "Test Tenant", "test.tenant", "unused-test-hash");
  db.prepare(`
    INSERT INTO sessions (id, tenant_id, token_hash, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(
    sessionId,
    tenantId,
    hashToken(token),
    new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  );
  db.prepare(`
    INSERT INTO notices (id, title, body, published_at)
    VALUES (?, ?, ?, ?)
  `).run(noticeId, "Water outage", "Water will be off from 10:00 to 12:00.", publishedAt);

  return { db, token, noticeId, publishedAt };
}

afterEach(async () => {
  await Promise.all(cleanupPaths.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("tenant notices route", () => {
  it("returns 401 without a tenant session", async () => {
    const { db } = await createNoticesFixture();
    const app = buildApp(db, { logger: false });

    const response = await app.inject({ method: "GET", url: "/api/v1/notices" });

    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it("returns schema-valid notices with a tenant session", async () => {
    const { db, token, noticeId, publishedAt } = await createNoticesFixture();
    const app = buildApp(db, { logger: false });

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/notices",
      headers: { cookie: `tenant_session=${token}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([{
      id: noticeId,
      title: "Water outage",
      body: "Water will be off from 10:00 to 12:00.",
      publishedAt,
      expiresAt: null,
    }]);
    await app.close();
  });
});
