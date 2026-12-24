import Database from "better-sqlite3";
import * as argon2 from "argon2";
import { randomUUID } from "node:crypto";

const [username, password, name] = process.argv.slice(2);
if (!username || !password || !name) {
  console.error("usage: node scripts/seed-owner.mjs <username> <password> <name>");
  process.exit(1);
}

const db = new Database("./data/gateway.db");
const hash = await argon2.hash(password);

db.prepare(
  "INSERT INTO owners (id, name, username, password_hash) VALUES (?, ?, ?, ?)",
).run(randomUUID(), name, username.toLowerCase(), hash);

console.log("owner created:", username);
