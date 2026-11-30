import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { makeDb, addUser, as } from "./db";

const ORG = "00000000-0000-0000-0000-0000000000a1"; // Game-Fit Loomis seed
const OWNER = "10000000-0000-0000-0000-000000000061";
const COACH = "10000000-0000-0000-0000-000000000062";
const PARENT = "10000000-0000-0000-0000-000000000063";
const OTHER = "10000000-0000-0000-0000-000000000064";
let db: PGlite, kid: string;

beforeAll(async () => {
  db = await makeDb();
  for (const u of [OWNER, COACH, PARENT, OTHER]) await addUser(db, u);
  await db.query("insert into org_members (org_id, user_id, role) values ($1,$2,'owner'), ($1,$3,'coach'), ($1,$4,'guardian')", [ORG, OWNER, COACH, PARENT]);
  kid = (await db.query<{ id: string }>("insert into athletes (first_name,last_name,birth_date) values ('Kid','Test','2012-01-15') returning id")).rows[0].id;
  await db.query("insert into guardians (athlete_id, user_id, is_primary) values ($1,$2,true)", [kid, PARENT]);
  await db.query("insert into program_athletes (org_id, athlete_id) values ($1,$2)", [ORG, kid]);
});

describe("program commitment policy", () => {
  it("Game-Fit Loomis ships with the coaches' commitment text (no PDF packet)", async () => {
    const o = (await db.query<{ commitment_title: string; commitment_text: string; packet_url: string }>("select commitment_title, commitment_text, packet_url from orgs where id=$1", [ORG])).rows[0];
    expect(o.commitment_text).toMatch(/not permitted to miss Game-Fit practices or tournaments/);
    expect(o.commitment_text).toMatch(/#teamgamefit/);
    expect(o.commitment_text).toMatch(/we do not train athletes strictly/);
    expect(o.commitment_text).not.toMatch(/recruit/i);
    expect(o.packet_url).toBeNull(); // the paper packet PDF was retired for the digital application
    expect((await db.query("select 1 from program_policy_versions where org_id=$1", [ORG])).rows).toHaveLength(2); // original wording + the "train" wording
  });
  it("only the owner can change it; clearing it turns it off", async () => {
    await expect(as(db, COACH, () => db.query("select set_program_policy($1,'x','y')", [ORG]))).rejects.toThrow(/Only the program owner/);
    await expect(as(db, PARENT, () => db.query("select set_program_policy($1,'x','y')", [ORG]))).rejects.toThrow(/Only the program owner/);
    await as(db, OWNER, () => db.query("select set_program_policy($1,'New title','New text for families')", [ORG]));
    expect((await db.query<{ commitment_text: string }>("select commitment_text from orgs where id=$1", [ORG])).rows[0].commitment_text).toBe("New text for families");
    expect((await db.query("select 1 from program_policy_versions where org_id=$1", [ORG])).rows).toHaveLength(3); // the old texts are kept
    await as(db, OWNER, () => db.query("select set_program_policy($1,'',' ')", [ORG]));
    expect((await db.query<{ commitment_text: string | null }>("select commitment_text from orgs where id=$1", [ORG])).rows[0].commitment_text).toBeNull();
    await as(db, PARENT, () => db.query("select accept_program_policy($1,$2,'Pat Parent')", [kid, ORG])); // no policy: nothing recorded, no error
    expect((await db.query("select 1 from consents where kind='commitment'")).rows).toHaveLength(0);
  });
  it("accepting records who, when, and which exact text; only the family can", async () => {
    await as(db, OWNER, () => db.query("select set_program_policy($1,'Commit','Be here every week.')", [ORG]));
    await expect(as(db, OTHER, () => db.query("select accept_program_policy($1,$2,'Stranger')", [kid, ORG]))).rejects.toThrow(/family/);
    await expect(as(db, COACH, () => db.query("select accept_program_policy($1,$2,'Coach')", [kid, ORG]))).rejects.toThrow(/family/);
    await expect(as(db, PARENT, () => db.query("select accept_program_policy($1,$2,' ')", [kid, ORG]))).rejects.toThrow(/full name/);
    await as(db, PARENT, () => db.query("select accept_program_policy($1,$2,'Pat Parent')", [kid, ORG]));
    const c = (await db.query<{ signer_name: string; version: string; guardian_user_id: string }>("select signer_name, version, guardian_user_id from consents where kind='commitment' and athlete_id=$1", [kid])).rows[0];
    expect(c).toMatchObject({ signer_name: "Pat Parent", guardian_user_id: PARENT });
    // the family and the coach can read back exactly what was accepted; a stranger cannot
    const text = (u: string) => as(db, u, () => db.query<{ body: string }>("select body from program_policy_versions where org_id=$1 and version=$2", [ORG, c.version]));
    expect((await text(PARENT)).rows[0].body).toBe("Be here every week.");
    expect((await text(COACH)).rows[0].body).toBe("Be here every week.");
    expect((await text(OTHER)).rows).toHaveLength(0);
  });
});

describe("optional permissions (photos, promo, texts)", () => {
  it("a family gives and takes back each permission; the record stays", async () => {
    await as(db, PARENT, () => db.query("select set_optional_consents($1,$2,true,true,true,'(530) 555-1212','Pat Parent')", [kid, ORG]));
    const on = () => as(db, PARENT, () => db.query<{ media: boolean; promo: boolean; sms: boolean; phone: string }>("select media, promo, sms, phone from optional_consents($1)", [kid])).then((r) => r.rows[0]);
    expect(await on()).toEqual({ media: true, promo: true, sms: true, phone: "5305551212" });
    await as(db, PARENT, () => db.query("select set_optional_consents($1,$2,null,false,false,null,null)", [kid, ORG])); // null leaves photos alone
    expect(await on()).toMatchObject({ media: true, promo: false, sms: false });
    expect((await db.query("select 1 from consents where kind in ('promo_release','sms_opt_in') and revoked_at is not null")).rows.length).toBe(2);
  });
  it("texts need a real number, and only the family can change anything", async () => {
    await expect(as(db, PARENT, () => db.query("select set_optional_consents($1,$2,null,null,true,'123',null)", [kid, ORG]))).rejects.toThrow(/mobile number/);
    await expect(as(db, COACH, () => db.query("select set_optional_consents($1,$2,true,true,true,'5305551212','Coach')", [kid, ORG]))).rejects.toThrow(/family/);
    await expect(as(db, OTHER, () => db.query("select set_optional_consents($1,$2,true,null,null,null,'X')", [kid, ORG]))).rejects.toThrow(/family/);
    expect(await as(db, COACH, () => db.query("select * from optional_consents($1)", [kid])).then((r) => r.rows)).toHaveLength(0);
  });
  it("a new number replaces the old opt-in instead of stacking", async () => {
    await as(db, PARENT, () => db.query("select set_optional_consents($1,$2,null,null,true,'5305559999','Pat Parent')", [kid, ORG]));
    await as(db, PARENT, () => db.query("select set_optional_consents($1,$2,null,null,true,'5305558888','Pat Parent')", [kid, ORG]));
    const live = (await db.query<{ detail: string }>("select detail from consents where kind='sms_opt_in' and athlete_id=$1 and revoked_at is null", [kid])).rows;
    expect(live).toEqual([{ detail: "5305558888" }]);
  });
});
