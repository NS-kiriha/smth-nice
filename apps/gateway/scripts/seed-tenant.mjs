import Database from "better-sqlite3";
import * as argon2 from "argon2";
import { randomUUID } from "node:crypto";

const [username, password, name, unitLabel] = process.argv.slice(2);
if (!username || !password || !name || !unitLabel) {
  console.error("usage: node scripts/seed-tenant.mjs <username> <password> <name> <unit>");
  process.exit(1);
}

const db = new Database("./data/gateway.db");
db.prepare("INSERT OR IGNORE INTO units (id, label) VALUES (?, ?)").run(randomUUID(), unitLabel);
const unit = db.prepare("SELECT id FROM units WHERE label = ?").get(unitLabel);
const hash = await argon2.hash(password);

db.prepare(
  "INSERT INTO tenants (id, name, username, password_hash, unit_id) VALUES (?, ?, ?, ?, ?)",
).run(randomUUID(), name, username.toLowerCase(), hash, unit.id);

console.log("tenant created:", username);
