import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

let db: PGlite;
const PARENT = "10000000-0000-0000-0000-0000000000d1";
const ORG = "00000000-0000-0000-0000-0000000000a1";
// the exact query the register page runs for "Already on ProLyt?"
const listed = () => as(db, PARENT, () => db.query<{ first_name: string }>(`
  select a.id, a.first_name, a.last_name from athletes a join guardians g on g.athlete_id = a.id and g.user_id = $1
  where not exists (select 1 from program_athletes pa where pa.athlete_id = a.id and pa.org_id = $2 and pa.status = 'active') order by a.first_name`, [PARENT, ORG]));

beforeAll(async () => { db = await makeDb(); await addUser(db, PARENT); await db.query("insert into org_members (org_id,user_id,role) values ($1,$2,'guardian')", [ORG, PARENT]); });

describe("Already on ProLyt? list", () => {
  it("an athlete the family has who isn't in this program is offered", async () => {
    const id = (await db.query<{ id: string }>("insert into athletes (first_name,last_name,birth_date) values ('Solo','Kid','2012-01-01') returning id")).rows[0].id;
    await db.query("insert into guardians (athlete_id,user_id,is_primary) values ($1,$2,true)", [id, PARENT]);
    expect((await listed()).rows.map((r) => r.first_name)).toEqual(["Solo"]);
  });
  it("one who registered here and then left is offered again", async () => {
    await as(db, PARENT, () => db.query("select register_athlete($1,'Leaver','Kid','2012-02-02'::date,null,null,null,null,'Pat',false,false,'Em','9165550142',null,null)", [ORG]));
    const id = (await db.query<{ id: string }>("select id from athletes where first_name='Leaver'")).rows[0].id;
    expect((await listed()).rows.map((r) => r.first_name)).toEqual(["Solo"]);
    await as(db, PARENT, () => db.query("select * from leave_program($1,$2)", [id, ORG]));
    expect((await listed()).rows.map((r) => r.first_name)).toEqual(["Leaver", "Solo"]);
  });
});
