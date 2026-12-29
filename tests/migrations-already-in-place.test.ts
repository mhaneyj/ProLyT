// Production once had updates 0097 to 0107 in place but not recorded, so startup re-ran 0097, hit a rule that already
// existed, and blocked every later update. Replaying them over themselves must work, in one transaction like production.
import { describe, it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyMigrations, migrationFiles, pgliteExec } from "@/lib/migrations";

const root = join(__dirname, "..");

describe("updates that are in place but not recorded", () => {
  for (const inPlace of ["0097", "0100", "0105", "0107"]) {
    it(`recovers when everything through ${inPlace} was applied by hand`, async () => {
      const db = new PGlite();
      const exec = pgliteExec(db);
      for (const f of ["00_auth.sql", "01_schema.sql", "02_seed.sql"]) await db.exec(readFileSync(join(root, "db", f), "utf8"));
      await exec("create table public.schema_migrations (name text primary key, applied_at timestamptz not null default now())");
      const files = migrationFiles(root);
      for (const m of files.filter((m) => m.name.slice(0, 4) <= inPlace)) {
        await exec(m.sql);
        if (m.name < "0097") await exec("insert into public.schema_migrations (name) values ($1)", [m.name]);
      }
      await exec("begin");
      const applied = await applyMigrations(exec, root);
      await exec("commit");
      expect(applied).toEqual(files.filter((m) => m.name >= "0097").map((m) => m.name));
      expect(await applyMigrations(exec, root)).toEqual([]);
    }, 120_000);
  }
});
