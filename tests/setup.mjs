import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { execute } from "../worker/store";

export const webp =
  "data:image/webp;base64," +
  Buffer.from("RIFF0000WEBPVP8 ").toString("base64");

/** A D1 and R2 stand-in running the real migrations on SQLite. */
export function setup() {
  const sql = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").sort())
    sql.exec(readFileSync("migrations/" + file, "utf8"));
  sql.exec(
    "INSERT INTO profiles(id,email,is_admin) VALUES('owner','owner@example.invalid',0),('other','other@example.invalid',0),('admin','admin@example.invalid',1)",
  );
  const DB = {
    prepare(query) {
      const stmt = sql.prepare(query);
      return {
        bind(...args) {
          return {
            now: () => stmt.run(...args),
            run: async () => ({ meta: stmt.run(...args) }),
            first: async (key) => {
              const row = stmt.get(...args) ?? null;
              return key && row ? row[key] : row;
            },
            all: async () => ({ results: stmt.all(...args) }),
          };
        },
      };
    },
  };
  // D1 runs a batch as one transaction.
  DB.batch = async (list) => {
    sql.exec("BEGIN");
    try {
      const done = list.map((s) => ({ meta: s.now() }));
      sql.exec("COMMIT");
      return done;
    } catch (e) {
      sql.exec("ROLLBACK");
      throw e;
    }
  };
  const files = new Map();
  const MEDIA = {
    put: async (key, data) => void files.set(key, data),
    get: async (key) => (files.has(key) ? { body: files.get(key) } : null),
  };
  const env = { DB, MEDIA, APP_SECRET: "test-secret-that-is-long-enough-000" };
  return {
    sql,
    DB,
    env,
    files,
    call: (user, action, body = {}) => execute(env, user, action, body),
  };
}
