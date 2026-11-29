import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

// Exercise production prepared statements using SQLite. Each batch is one
// transaction, matching the commit/rollback contract of D1Database.batch.
export function connect(path = ":memory:") {
  const native = new DatabaseSync(path);
  native.exec("PRAGMA busy_timeout=15000; PRAGMA foreign_keys=ON");
  const db = {
    prepare(sql) {
      return { bind(...args) { return { sql, args }; } };
    },
    async batch(statements) {
      native.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map(({ sql, args }) => ({ results: native.prepare(sql).all(...args) }));
        native.exec("COMMIT");
        return results;
      } catch (error) {
        native.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { native, db };
}

export function init(native) {
  native.exec(readFileSync(new URL("../migrations/0002_domain.sql", import.meta.url), "utf8"));
  native.exec(readFileSync(new URL("../seed.sql", import.meta.url), "utf8"));
}
export function as(db, role, rid = "r1", id = role) {
  return { db, actor: { role, id, restaurantId: rid, email: role + "@tableflow.test", name: role } };
}
