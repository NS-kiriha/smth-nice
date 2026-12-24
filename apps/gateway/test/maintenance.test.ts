import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { hashToken } from "../src/auth.js";
import { openDatabase } from "../src/db.js";

const cleanupPaths: string[] = [];

async function createMaintenanceFixture() {
  const directory = await mkdtemp(join(tmpdir(), "smth-nice-maintenance-"));
  cleanupPaths.push(directory);
  const db = await openDatabase(join(directory, "gateway.db"));
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const unitA = randomUUID();
  const unitB = randomUUID();
  const tokenA = "maintenance-test-session-token-a";
  const requestA1 = randomUUID();
  const requestA2 = randomUUID();
  const requestB = randomUUID();

  db.prepare("INSERT INTO units (id, label) VALUES (?, ?), (?, ?)")
    .run(unitA, "A-1", unitB, "B-1");
  db.prepare(`
    INSERT INTO tenants (id, name, username, password_hash, unit_id)
    VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)
  `).run(
    tenantA, "Tenant A", "tenant.a", "unused-test-hash", unitA,
    tenantB, "Tenant B", "tenant.b", "unused-test-hash", unitB,
  );
  db.prepare(`
    INSERT INTO sessions (id, tenant_id, token_hash, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(
    randomUUID(),
    tenantA,
    hashToken(tokenA),
    new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  );

  const insertRequest = db.prepare(`
    INSERT INTO maintenance_requests
      (id, tenant_id, unit_id, body, photo_path, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, NULL, 'open', ?, ?)
  `);
  insertRequest.run(
    requestA1,
    tenantA,
    unitA,
    "Older issue",
    "2026-01-01T10:00:00.000Z",
    "2026-01-01T10:00:00.000Z",
  );
  insertRequest.run(
    requestA2,
    tenantA,
    unitA,
    "Newer issue",
    "2026-01-02T10:00:00.000Z",
    "2026-01-02T10:00:00.000Z",
  );
  insertRequest.run(
    requestB,
    tenantB,
    unitB,
    "Tenant B issue",
    "2026-01-03T10:00:00.000Z",
    "2026-01-03T10:00:00.000Z",
  );

  return { db, tokenA, tenantA, tenantB, unitA, unitB, requestA1, requestA2, requestB };
}

afterEach(async () => {
  await Promise.all(cleanupPaths.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("tenant maintenance routes", () => {
  it("returns 401 for GET and POST without a tenant session", async () => {
    const { db } = await createMaintenanceFixture();
    const app = buildApp(db, { logger: false });

    const getResponse = await app.inject({ method: "GET", url: "/api/v1/maintenance" });
    const postResponse = await app.inject({
      method: "POST",
      url: "/api/v1/maintenance",
      payload: { body: "Leaky sink" },
    });

    expect(getResponse.statusCode).toBe(401);
    expect(postResponse.statusCode).toBe(401);
    await app.close();
  });

  it("uses the session tenant and unit instead of IDs supplied in the POST body", async () => {
    const { db, tokenA, tenantA, tenantB, unitA, unitB } = await createMaintenanceFixture();
    const app = buildApp(db, { logger: false });

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/maintenance",
      headers: { cookie: `tenant_session=${tokenA}` },
      payload: {
        body: "  Leaky sink  ",
        tenantId: tenantB,
        unitId: unitB,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      tenantId: tenantA,
      unitId: unitA,
      body: "Leaky sink",
      photoPath: null,
      status: "open",
    });
    expect(db.prepare(`
      SELECT tenant_id AS tenantId, unit_id AS unitId
      FROM maintenance_requests WHERE id = ?
    `).get(response.json().id)).toEqual({ tenantId: tenantA, unitId: unitA });
    await app.close();
  });

  it("returns only the session tenant's requests, newest first", async () => {
    const { db, tokenA, tenantA, unitA, requestA1, requestA2 } =
      await createMaintenanceFixture();
    const app = buildApp(db, { logger: false });

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/maintenance",
      headers: { cookie: `tenant_session=${tokenA}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      {
        id: requestA2,
        tenantId: tenantA,
        unitId: unitA,
        body: "Newer issue",
        photoPath: null,
        status: "open",
        createdAt: "2026-01-02T10:00:00.000Z",
        updatedAt: "2026-01-02T10:00:00.000Z",
      },
      {
        id: requestA1,
        tenantId: tenantA,
        unitId: unitA,
        body: "Older issue",
        photoPath: null,
        status: "open",
        createdAt: "2026-01-01T10:00:00.000Z",
        updatedAt: "2026-01-01T10:00:00.000Z",
      },
    ]);
    await app.close();
  });
});
