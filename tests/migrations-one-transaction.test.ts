// Production applies every pending migration in ONE transaction (ensureSchema). Postgres refuses to
// use a freshly added enum value inside the same transaction, which broke /register once.
// The normal test setup commits each file separately, so this replays the recent ones the way production does.
import { describe, it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyMigrations, migrationFiles, pgliteExec } from "@/lib/migrations";

const root = join(__dirname, "..");
const FIRST_BATCHED = "0065"; // everything from here on is replayed in a single transaction

describe("migrations", () => {
  it("apply cleanly together in a single transaction", async () => {
    const db = new PGlite();
    const exec = pgliteExec(db);
    for (const f of ["00_auth.sql", "01_schema.sql", "02_seed.sql"]) await db.exec(readFileSync(join(root, "db", f), "utf8"));
    await exec("create table public.schema_migrations (name text primary key, applied_at timestamptz not null default now())");
    for (const m of migrationFiles(root).filter((m) => m.name < FIRST_BATCHED)) {
      await exec(m.sql);
      await exec("insert into public.schema_migrations (name) values ($1)", [m.name]);
    }
    await exec("begin");
    try {
      const applied = await applyMigrations(exec, root);
      expect(applied.length).toBeGreaterThan(5);
      await exec("commit");
    } catch (e) {
      await exec("rollback").catch(() => {});
      throw e;
    }
  }, 120_000);
});
