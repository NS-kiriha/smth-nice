import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { hashToken } from "../src/auth.js";
import { openDatabase } from "../src/db.js";

const cleanupPaths: string[] = [];

async function createRentFixture() {
  const directory = await mkdtemp(join(tmpdir(), "smth-nice-rent-"));
  cleanupPaths.push(directory);
  const db = await openDatabase(join(directory, "gateway.db"));
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const unitA = randomUUID();
  const unitB = randomUUID();
  const tokenA = "rent-test-session-token-a";
  const chargeA1 = randomUUID();
  const chargeA2 = randomUUID();
  const chargeB = randomUUID();
  const paymentA1 = randomUUID();
  const paymentA2 = randomUUID();
  const paymentB = randomUUID();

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

  const insertCharge = db.prepare(`
    INSERT INTO rent_charges
      (id, tenant_id, unit_id, amount_cents, currency, due_date, period_label, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertCharge.run(chargeA1, tenantA, unitA, 120000, "USD", "2026-01-01", "January 2026", "paid");
  insertCharge.run(chargeA2, tenantA, unitA, 120000, "USD", "2026-02-01", "February 2026", "pending");
  insertCharge.run(chargeB, tenantB, unitB, 99000, "USD", "2026-03-01", "March 2026", "paid");

  const insertPayment = db.prepare(`
    INSERT INTO rent_payments
      (id, charge_id, tenant_id, amount_cents, currency, paid_at, note, recorded_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertPayment.run(paymentA1, chargeA1, tenantA, 120000, "USD", "2026-01-02T12:00:00.000Z", null, "Manager");
  insertPayment.run(paymentA2, chargeA1, tenantA, 10000, "USD", "2026-01-03T12:00:00.000Z", "Partial", "Manager");
  insertPayment.run(paymentB, chargeB, tenantB, 99000, "USD", "2026-03-02T12:00:00.000Z", null, "Manager");

  return { db, tokenA, tenantA, unitA, chargeA1, chargeA2, paymentA1, paymentA2 };
}

afterEach(async () => {
  await Promise.all(cleanupPaths.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("tenant rent route", () => {
  it("returns 401 without a tenant session", async () => {
    const { db } = await createRentFixture();
    const app = buildApp(db, { logger: false });

    const response = await app.inject({ method: "GET", url: "/api/v1/rent" });

    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it("returns only the session tenant's charges with payments attached to their charge", async () => {
    const { db, tokenA, tenantA, unitA, chargeA1, chargeA2, paymentA1, paymentA2 } =
      await createRentFixture();
    const app = buildApp(db, { logger: false });

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/rent",
      headers: { cookie: `tenant_session=${tokenA}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      {
        id: chargeA2,
        tenantId: tenantA,
        unitId: unitA,
        amountCents: 120000,
        currency: "USD",
        dueDate: "2026-02-01",
        periodLabel: "February 2026",
        status: "pending",
        payments: [],
      },
      {
        id: chargeA1,
        tenantId: tenantA,
        unitId: unitA,
        amountCents: 120000,
        currency: "USD",
        dueDate: "2026-01-01",
        periodLabel: "January 2026",
        status: "paid",
        payments: [
          {
            id: paymentA1,
            chargeId: chargeA1,
            tenantId: tenantA,
            amountCents: 120000,
            currency: "USD",
            paidAt: "2026-01-02T12:00:00.000Z",
            note: null,
            recordedBy: "Manager",
          },
          {
            id: paymentA2,
            chargeId: chargeA1,
            tenantId: tenantA,
            amountCents: 10000,
            currency: "USD",
            paidAt: "2026-01-03T12:00:00.000Z",
            note: "Partial",
            recordedBy: "Manager",
          },
        ],
      },
    ]);

    await app.close();
  });
});
