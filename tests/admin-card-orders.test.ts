// The admin card orders page reads the customer's email from the sign-in table, which no app user may read, staff included.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { addUser, as, makeDb } from "./db";

const page = readFileSync(join(__dirname, "../src/app/(app)/admin/cards/page.tsx"), "utf8");
const sql = /q<O>\(`([\s\S]+?)`\)/.exec(page)![1];
const ADMIN = "10000000-0000-0000-0000-0000000000f1", PARENT = "10000000-0000-0000-0000-0000000000f2";

describe("admin card orders", () => {
  it("lists orders with the customer's email, after checking the viewer is ProLyt staff", async () => {
    const db = await makeDb();
    await addUser(db, ADMIN); await addUser(db, PARENT, "parent@example.com");
    await db.query("insert into platform_admins (user_id) values ($1)", [ADMIN]);
    const kid = (await as(db, PARENT, () => db.query<{ id: string }>("select add_my_athlete('Card','Kid','2012-01-01',2030,'WR',null,'Pat Parent') id"))).rows[0].id;
    await db.query("insert into card_orders (athlete_id, user_id, tier, qty) values ($1, $2, 'player', 1)", [kid, PARENT]);
    await expect(as(db, ADMIN, () => db.query(sql))).rejects.toThrow(/permission denied/); // why the page can't run it as the signed-in user
    const { rows } = await db.query<{ athlete: string; email: string }>(sql);
    expect(rows).toMatchObject([{ athlete: "Card Kid", email: "parent@example.com" }]);
    expect(page.indexOf("await requirePlatformAdmin()")).toBeLessThan(page.indexOf("asService((q)"));
  });
});
