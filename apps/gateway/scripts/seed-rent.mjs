import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";

const [username] = process.argv.slice(2);
if (!username) {
  console.error("usage: node scripts/seed-rent.mjs <username>");
  process.exit(1);
}

const db = new Database("./data/gateway.db");
const tenant = db
  .prepare("SELECT id, unit_id FROM tenants WHERE username = ?")
  .get(username.toLowerCase());
if (!tenant) {
  console.error("no such tenant:", username);
  process.exit(1);
}

const insertCharge = db.prepare(
  "INSERT INTO rent_charges (id, tenant_id, unit_id, amount_cents, currency, due_date, period_label, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
);
const insertPayment = db.prepare(
  "INSERT INTO rent_payments (id, charge_id, tenant_id, amount_cents, currency, paid_at, note, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
);

const novCharge = randomUUID();
const decCharge = randomUUID();

db.transaction(() => {
  insertCharge.run(novCharge, tenant.id, tenant.unit_id, 1500000, "NPR", "2026-11-01", "November 2026", "paid");
  insertPayment.run(randomUUID(), novCharge, tenant.id, 1500000, "NPR", new Date().toISOString(), "Cash", "Test Manager");
  insertCharge.run(decCharge, tenant.id, tenant.unit_id, 1500000, "NPR", "2026-12-01", "December 2026", "pending");
})();

console.log("rent seeded for", username);
