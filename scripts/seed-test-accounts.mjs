// Test accounts, one per role, all with the same password, in their own "ProLyt Test Program".
//
//   DATABASE_URL="postgres://…staging…" TEST_ACCOUNTS_OK=1 node scripts/seed-test-accounts.mjs
//
// Run it against a STAGING database (a new empty Neon project or branch), not production: these accounts share
// one password and include a ProLyt admin. As a guard it refuses to run if the database already has real
// accounts (more than 5 outside the test domain) unless FORCE=1.
// Safe to re-run: it resets the passwords and leaves everything else alone.
import { randomBytes, scrypt } from "node:crypto";
import { fileURLToPath } from "node:url";

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }; // must match src/lib/session.ts
const hash = async (pw) => {
  const salt = randomBytes(16);
  const key = await new Promise((ok, no) => scrypt(pw.normalize("NFKC"), salt, 32, SCRYPT, (e, k) => (e ? no(e) : ok(k))));
  return `scrypt$${SCRYPT.N}$${salt.toString("base64url")}$${key.toString("base64url")}`;
};
const yearsAgo = (n, month = 5, day = 15) => { const d = new Date(); return `${d.getUTCFullYear() - n}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`; };

export const TEST_PASSWORD = "ProLyt-Test-2026";
export const TEST_ACCOUNTS = [
  ["admin", "Test Admin", "ProLyt staff: every program, person and permission"],
  ["owner", "Test Owner", "Program owner: settings, payments, coaches, teams"],
  ["coach", "Test Coach", "Coach: rosters, sessions, results, film"],
  ["parent", "Test Parent", "Parent of a 15-year-old (Test Youth)"],
  ["player", "Test Player", "18+ athlete with their own login and no parent"],
  ["college", "Test College Coach", "Verified college coach (cannot see anyone until a player opts in)"],
];

export async function seedTestAccounts(db, { password = TEST_PASSWORD, domain = "prolyt.test", force = false } = {}) {
  const q = async (sql, p = []) => (await db.query(sql, p)).rows;
  const [{ n }] = await q("select count(*)::int n from auth.users where email not like $1", [`%@${domain}`]);
  if (n > 5 && !force) throw new Error(`This database has ${n} real accounts. Shared-password test accounts don't belong here. Use a staging database, or set FORCE=1 if you are sure.`);

  const email = (k) => `${k}@${domain}`;
  const pwHash = await hash(password);
  const ids = {};
  for (const [k, name] of TEST_ACCOUNTS) {
    const [u] = await q(
      `insert into auth.users (email, password_hash, password_changed_at) values ($1, $2, now())
       on conflict (email) do update set password_hash = excluded.password_hash, password_changed_at = now(), disabled_at = null returning id`, [email(k), pwHash]);
    ids[k] = u.id;
    await q("update profiles set full_name = $2, email = $3 where id = $1", [u.id, name, email(k)]);
  }

  // Program
  const [org] = await q(
    `insert into orgs (name, slug, recruiting_enabled) values ('ProLyt Test Program', 'prolyt-test', true)
     on conflict (slug) do update set recruiting_enabled = true returning id`);
  for (const [k, role] of [["owner", "owner"], ["coach", "coach"], ["parent", "guardian"]]) {
    await q("insert into org_members (org_id, user_id, role) values ($1, $2, $3) on conflict do nothing", [org.id, ids[k], role]);
  }
  await q("insert into platform_admins (user_id) values ($1) on conflict do nothing", [ids.admin]);

  let [team] = await q("select id from teams where org_id = $1 and name = 'Test Varsity'", [org.id]);
  if (!team) [team] = await q("insert into teams (org_id, name, level, season) values ($1, 'Test Varsity', 'varsity', 'Fall 2026') returning id", [org.id]);

  const athlete = async (first, last, birth, grad, pos, userId) => {
    const [ex] = await q("select id from athletes where first_name = $1 and last_name = $2 and created_by = $3", [first, last, ids.owner]);
    const a = ex ?? (await q(
      `insert into athletes (first_name, last_name, birth_date, grad_year, position, user_id, created_by, parent_approved_at)
       values ($1, $2, $3, $4, $5, $6, $7, now()) returning id`, [first, last, birth, grad, pos, userId, ids.owner]))[0];
    await q("insert into program_athletes (org_id, athlete_id, connected_by) values ($1, $2, $3) on conflict (org_id, athlete_id) do update set status = 'active'", [org.id, a.id, ids.owner]);
    await q("update stints set team_id = $1, level = 'varsity' where athlete_id = $2 and org_id = $3 and ended_on is null and source = 'org' and team_id is null", [team.id, a.id, org.id]);
    return a.id;
  };

  // A 15-year-old with a parent; the parent approved and signed the program's forms.
  const youth = await athlete("Test", "Youth", yearsAgo(15), new Date().getUTCFullYear() + 3, "WR", null);
  await q("insert into guardians (athlete_id, user_id, relationship, is_primary) values ($1, $2, 'parent', true) on conflict do nothing", [youth, ids.parent]);
  if (!(await q("select 1 from consents where athlete_id = $1", [youth])).length) {
    for (const [kind, orgId, version] of [["parental_verification", null, "seed"], ["participation", org.id, "seed"], ["waiver", org.id, "seed"]]) {
      await q("insert into consents (athlete_id, org_id, guardian_user_id, kind, version, signer_name) values ($1, $2, $3, $4, $5, 'Test Parent')", [youth, orgId, ids.parent, kind, version]);
    }
  }

  // An adult athlete who owns their own profile. Recruiting stays hidden until they choose otherwise.
  await athlete("Test", "Player", yearsAgo(19), new Date().getUTCFullYear() + 1, "OL", ids.player);

  // A verified college and a college coach who can contact athletes.
  let [school] = await q("select id from schools where name = 'Test State University'");
  if (!school) [school] = await q("insert into schools (name, domain, level, staff_url, status, verified_at) values ('Test State University', 'teststate.edu', 'NCAA D2', 'https://example.com/staff', 'verified', now()) returning id");
  await q(
    `insert into college_members (user_id, school_id, role, status, title, can_contact, attested_not_agent_at, conduct_accepted_at, approved_at)
     values ($1, $2, 'coach', 'active', 'Offensive Line Coach', true, now(), now(), now())
     on conflict (user_id) do update set status = 'active', can_contact = true`, [ids.college, school.id]);

  return { org: org.id, slug: "prolyt-test", password, accounts: TEST_ACCOUNTS.map(([k, name, what]) => ({ email: email(k), name, what })) };
}

// CLI
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.env.DATABASE_URL) { console.error("Set DATABASE_URL to a STAGING database first."); process.exit(1); }
  if (process.env.TEST_ACCOUNTS_OK !== "1") { console.error("Set TEST_ACCOUNTS_OK=1 to confirm this is not your production database."); process.exit(1); }
  const { default: pg } = await import("pg");
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    const r = await seedTestAccounts(c, { password: process.env.TEST_PASSWORD || TEST_PASSWORD, domain: process.env.TEST_EMAIL_DOMAIN || "prolyt.test", force: process.env.FORCE === "1" });
    console.log(`\nTest program: ${r.slug}   Password for every account: ${r.password}\n`);
    for (const a of r.accounts) console.log(`  ${a.email.padEnd(28)} ${a.what}`);
    console.log("\nSign in at the sign-in page: Use a password instead.");
  } catch (e) { console.error(e.message); process.exitCode = 1; } finally { await c.end(); }
}
