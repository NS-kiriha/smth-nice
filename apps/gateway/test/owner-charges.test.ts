import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { hashToken } from "../src/auth.js";
import { openDatabase } from "../src/db.js";

const cleanupPaths: string[] = [];

async function createOwnerChargesFixture() {
  const directory = await mkdtemp(join(tmpdir(), "smth-nice-owner-charges-"));
  cleanupPaths.push(directory);
  const db = await openDatabase(join(directory, "gateway.db"));
  const ownerId = randomUUID();
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const inactiveTenant = randomUUID();
  const unassignedTenant = randomUUID();
  const unitA = randomUUID();
  const unitB = randomUUID();
  const ownerToken = "owner-charges-test-session";
  const tenantTokenA = "owner-charges-tenant-session-a";
  const tenantTokenB = "owner-charges-tenant-session-b";
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  db.prepare("INSERT INTO units (id, label) VALUES (?, ?), (?, ?)")
    .run(unitA, "Charge A-1", unitB, "Charge B-1");
  db.prepare(`
    INSERT INTO tenants (id, name, username, password_hash, unit_id, active)
    VALUES (?, ?, ?, ?, ?, 1), (?, ?, ?, ?, ?, 1),
           (?, ?, ?, ?, NULL, 0), (?, ?, ?, ?, NULL, 1)
  `).run(
    tenantA, "Tenant A", "charge.tenant.a", "unused-test-hash", unitA,
    tenantB, "Tenant B", "charge.tenant.b", "unused-test-hash", unitB,
    inactiveTenant, "Inactive Tenant", "charge.tenant.inactive", "unused-test-hash",
    unassignedTenant, "Unassigned Tenant", "charge.tenant.unassigned", "unused-test-hash",
  );
  db.prepare(`
    INSERT INTO owners (id, name, username, password_hash)
    VALUES (?, ?, ?, ?)
  `).run(ownerId, "Test Owner", "charges.owner", "unused-test-hash");

  const insertSession = db.prepare(`
    INSERT INTO owner_sessions (id, owner_id, token_hash, expires_at)
    VALUES (?, ?, ?, ?)
  `);
  insertSession.run(randomUUID(), ownerId, hashToken(ownerToken), expiresAt);
  const insertTenantSession = db.prepare(`
    INSERT INTO sessions (id, tenant_id, token_hash, expires_at)
    VALUES (?, ?, ?, ?)
  `);
  insertTenantSession.run(randomUUID(), tenantA, hashToken(tenantTokenA), expiresAt);
  insertTenantSession.run(randomUUID(), tenantB, hashToken(tenantTokenB), expiresAt);

  return {
    db,
    ownerToken,
    tenantTokenA,
    tenantTokenB,
    tenantA,
    tenantB,
    inactiveTenant,
    unassignedTenant,
    unitA,
    unitB,
  };
}

function createPayload(tenantId: string, extra: Record<string, unknown> = {}) {
  return {
    tenantId,
    amountCents: 125000,
    currency: "USD",
    dueDate: "2026-09-01",
    periodLabel: " September 2026 ",
    ...extra,
  };
}

afterEach(async () => {
  await Promise.all(cleanupPaths.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("owner charge routes", () => {
  it("requires an owner session on create and list", async () => {
    const { db } = await createOwnerChargesFixture();
    const app = buildApp(db, { logger: false });

    const responses = await Promise.all([
      app.inject({
        method: "POST",
        url: "/api/v1/owner/charges",
        payload: createPayload(randomUUID()),
      }),
      app.inject({ method: "GET", url: "/api/v1/owner/charges" }),
    ]);

    for (const response of responses) {
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({
        error: { code: "UNAUTHENTICATED", message: "A valid owner session is required" },
      });
    }
    await app.close();
  });

  it("rejects tenant sessions on create and list", async () => {
    const { db, tenantTokenA, tenantA } = await createOwnerChargesFixture();
    const app = buildApp(db, { logger: false });
    const headers = { cookie: `tenant_session=${tenantTokenA}` };

    const responses = await Promise.all([
      app.inject({
        method: "POST",
        url: "/api/v1/owner/charges",
        headers,
        payload: createPayload(tenantA),
      }),
      app.inject({ method: "GET", url: "/api/v1/owner/charges", headers }),
    ]);

    for (const response of responses) {
      expect(response.statusCode).toBe(401);
      expect(response.json().error.message).toBe("A valid owner session is required");
    }
    await app.close();
  });

  it("creates a pending charge using the tenant's unit and exposes it to that tenant", async () => {
    const { db, ownerToken, tenantTokenA, tenantA, unitA, unitB } =
      await createOwnerChargesFixture();
    const app = buildApp(db, { logger: false });
    const clientId = randomUUID();

    const created = await app.inject({
      method: "POST",
      url: "/api/v1/owner/charges",
      headers: { cookie: `owner_session=${ownerToken}` },
      payload: createPayload(tenantA, {
        unitId: unitB,
        unit_id: unitB,
        status: "paid",
        id: clientId,
      }),
    });

    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      tenantId: tenantA,
      unitId: unitA,
      amountCents: 125000,
      currency: "USD",
      dueDate: "2026-09-01",
      periodLabel: "September 2026",
      status: "pending",
      payments: [],
    });
    expect(created.json().id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(created.json().id).not.toBe(clientId);

    const tenantList = await app.inject({
      method: "GET",
      url: "/api/v1/rent",
      headers: { cookie: `tenant_session=${tenantTokenA}` },
    });
    expect(tenantList.statusCode).toBe(200);
    expect(tenantList.json()).toEqual([created.json()]);
    await app.close();
  });

  it("returns not found for unknown tenants and conflict for inactive tenants", async () => {
    const { db, ownerToken, inactiveTenant, unassignedTenant } =
      await createOwnerChargesFixture();
    const app = buildApp(db, { logger: false });
    const headers = { cookie: `owner_session=${ownerToken}` };

    const missing = await app.inject({
      method: "POST",
      url: "/api/v1/owner/charges",
      headers,
      payload: createPayload(randomUUID()),
    });
    const inactive = await app.inject({
      method: "POST",
      url: "/api/v1/owner/charges",
      headers,
      payload: createPayload(inactiveTenant),
    });
    const unassigned = await app.inject({
      method: "POST",
      url: "/api/v1/owner/charges",
      headers,
      payload: createPayload(unassignedTenant),
    });

    expect(missing.statusCode).toBe(404);
    expect(inactive.statusCode).toBe(409);
    expect(unassigned.statusCode).toBe(409);
    await app.close();
  });

  it("rejects duplicate tenant periods", async () => {
    const { db, ownerToken, tenantA } = await createOwnerChargesFixture();
    const app = buildApp(db, { logger: false });
    const request = {
      method: "POST" as const,
      url: "/api/v1/owner/charges",
      headers: { cookie: `owner_session=${ownerToken}` },
      payload: createPayload(tenantA),
    };

    expect((await app.inject(request)).statusCode).toBe(201);
    expect((await app.inject(request)).statusCode).toBe(409);
    await app.close();
  });

  it("supports the full 100-character period label in created and tenant rent responses", async () => {
    const { db, ownerToken, tenantTokenA, tenantA } = await createOwnerChargesFixture();
    const app = buildApp(db, { logger: false });
    const periodLabel = "P".repeat(100);

    const created = await app.inject({
      method: "POST",
      url: "/api/v1/owner/charges",
      headers: { cookie: `owner_session=${ownerToken}` },
      payload: createPayload(tenantA, { periodLabel }),
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().periodLabel).toBe(periodLabel);

    const tenantList = await app.inject({
      method: "GET",
      url: "/api/v1/rent",
      headers: { cookie: `tenant_session=${tenantTokenA}` },
    });
    expect(tenantList.statusCode).toBe(200);
    expect(tenantList.json()[0].periodLabel).toBe(periodLabel);
    await app.close();
  });

  it("validates amount, currency, and real calendar dates", async () => {
    const { db, ownerToken, tenantA } = await createOwnerChargesFixture();
    const app = buildApp(db, { logger: false });
    const headers = { cookie: `owner_session=${ownerToken}` };
    const invalidPayloads = [
      { amountCents: 10.5, periodLabel: "float" },
      { amountCents: -1, periodLabel: "negative" },
      { amountCents: 0, periodLabel: "zero" },
      { amountCents: 1_000_000_001, periodLabel: "too large" },
      { currency: "US", periodLabel: "bad currency" },
      { dueDate: "2026-02-31", periodLabel: "bad date" },
    ];

    for (const invalid of invalidPayloads) {
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/owner/charges",
        headers,
        payload: createPayload(tenantA, invalid),
      });
      expect(response.statusCode).toBe(400);
    }
    await app.close();
  });

  it("keeps charges isolated between tenants and lists owner charges with payments and filters", async () => {
    const { db, ownerToken, tenantTokenA, tenantA, tenantB, unitA, unitB } =
      await createOwnerChargesFixture();
    const app = buildApp(db, { logger: false });
    const ownerHeaders = { cookie: `owner_session=${ownerToken}` };
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/owner/charges",
      headers: ownerHeaders,
      payload: createPayload(tenantB),
    });
    expect(created.statusCode).toBe(201);
    const chargeId = created.json().id as string;
    const tenantACharge = await app.inject({
      method: "POST",
      url: "/api/v1/owner/charges",
      headers: ownerHeaders,
      payload: createPayload(tenantA, {
        dueDate: "2026-08-01",
        periodLabel: "August 2026",
      }),
    });
    expect(tenantACharge.statusCode).toBe(201);
    const paymentId = randomUUID();
    db.prepare(`
      INSERT INTO rent_payments
        (id, charge_id, tenant_id, amount_cents, currency, paid_at, note, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      paymentId,
      chargeId,
      tenantB,
      125000,
      "USD",
      "2026-09-02T12:00:00.000Z",
      null,
      "Test Owner",
    );

    const tenantList = await app.inject({
      method: "GET",
      url: "/api/v1/rent",
      headers: { cookie: `tenant_session=${tenantTokenA}` },
    });
    expect(tenantList.statusCode).toBe(200);
    expect(tenantList.json()).toEqual([tenantACharge.json()]);

    const ownerList = await app.inject({
      method: "GET",
      url: "/api/v1/owner/charges",
      headers: ownerHeaders,
    });
    const filteredList = await app.inject({
      method: "GET",
      url: `/api/v1/owner/charges?tenantId=${tenantB}`,
      headers: ownerHeaders,
    });
    expect(ownerList.statusCode).toBe(200);
    expect(ownerList.json()).toHaveLength(2);
    expect(ownerList.json()[0]).toMatchObject({
      id: chargeId,
      tenantId: tenantB,
      unitId: unitB,
      payments: [{ id: paymentId, chargeId, tenantId: tenantB }],
    });
    expect(ownerList.json()[1]).toMatchObject({
      id: tenantACharge.json().id,
      tenantId: tenantA,
      unitId: unitA,
    });
    expect(filteredList.json()).toEqual([ownerList.json()[0]]);
    await app.close();
  });
});
