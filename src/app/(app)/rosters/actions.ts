"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";
import { newShareToken, shareHash } from "@/lib/share";
import { emailRosterInvite } from "@/lib/roster-invite";
import { parseBirth, parseRoster, type RosterRow } from "@/lib/roster-csv";

const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s);

export async function setTeamMember(form: FormData) {
  const me = await requireMe();
  const team = form.get("team"), athlete = form.get("athlete");
  if (!isId(team) || !isId(athlete)) redirect(`/rosters?error=${encodeURIComponent("Pick an athlete")}#t-${team}`);
  try {
    await asUser(me.id, (q) => q("select set_team_member($1, $2, $3)", [team, athlete, form.get("on") === "1"]));
  } catch (e) {
    redirect(`/rosters?error=${encodeURIComponent(dbMessage(e))}#t-${team}`);
  }
  revalidatePath("/rosters");
  redirect(`/rosters#t-${team}`);
}

export type AddState = { ok?: string; error?: string; lines?: { name: string; note: string; bad?: boolean }[] };

type Team = { id: string; name: string };

async function ctx(teamId: unknown) {
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("roster.manage")) throw new Error("You can't manage this roster");
  const program = me.programs.find((p) => p.id === me.orgId)?.name ?? "your program";
  let team: Team | null = null;
  if (teamId) {
    if (!isId(teamId)) throw new Error("Pick one of your teams");
    const [t] = await asUser(me.id, (q) => q<Team>("select id, name from teams where id = $1 and org_id = $2 and active", [teamId, me.orgId]));
    if (!t) throw new Error("Pick one of your teams");
    team = t;
  }
  return { me, program, team };
}

/** Adds one row. Emails the invite after the database write, so a failed email never loses the player. */
async function addRow(c: Awaited<ReturnType<typeof ctx>>, r: Omit<RosterRow, "line">, sendInvite: boolean): Promise<{ note: string; bad?: boolean }> {
  const token = r.email && sendInvite ? newShareToken() : null;
  const withEmail = !!r.email;
  // Without "send invites", the player is added with no link at all; staff can invite from the roster later.
  const [row] = await asUser(c.me.id, (q) => q<{ athlete_id: string; outcome: string; invite_kind: string | null }>(
    "select * from coach_add_player($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
    [c.me.orgId, c.team?.id ?? null, r.first, r.last, r.birth, r.grad, r.position || null, r.jersey || null,
      sendInvite ? r.email || null : null, token ? shareHash(token) : null]));
  const base = row.outcome === "existing" ? "Already in your program" + (c.team ? `, placed on ${c.team.name}` : "") : "Added" + (c.team ? ` to ${c.team.name}` : "");
  if (!token || !row.invite_kind) return { note: withEmail && !sendInvite ? `${base}. Not invited yet.` : base };
  try {
    await emailRosterInvite({ userId: c.me.id, coach: c.me.name, email: r.email, kind: row.invite_kind as "parent" | "athlete", first: r.first, program: c.program, team: c.team?.name ?? null, token });
    return { note: `${base}. Invite sent to ${r.email}${row.invite_kind === "parent" ? " (parent approves)" : ""}.` };
  } catch (e) {
    return { note: `${base}, but the invite email failed: ${(e as Error).message} Use Invite on the roster to retry.`, bad: true };
  }
}

export async function addPlayer(_prev: AddState, form: FormData): Promise<AddState> {
  try {
    const c = await ctx(form.get("team"));
    const birth = parseBirth(String(form.get("birth") ?? ""));
    if (!birth) return { error: "Enter a real birth date" };
    const gradRaw = String(form.get("grad") ?? "").trim();
    if (gradRaw && !/^20\d\d$/.test(gradRaw)) return { error: "Graduation year should look like 2027" };
    const r = { first: String(form.get("first") ?? ""), last: String(form.get("last") ?? ""), birth, grad: gradRaw ? Number(gradRaw) : null,
      position: String(form.get("position") ?? ""), jersey: String(form.get("jersey") ?? "").replace(/^#/, ""), email: String(form.get("email") ?? "").trim().toLowerCase() };
    const res = await addRow(c, r, form.get("invite") === "1");
    revalidatePath("/rosters");
    return res.bad ? { error: res.note } : { ok: `${r.first} ${r.last}: ${res.note}` };
  } catch (e) {
    return { error: dbMessage(e) };
  }
}

export async function importPlayers(_prev: AddState, form: FormData): Promise<AddState> {
  try {
    const c = await ctx(form.get("team"));
    let text = String(form.get("list") ?? "");
    const file = form.get("file");
    if (file instanceof File && file.size > 0) {
      if (file.size > 500_000) return { error: "That file is too big. Use a roster list under 500 KB." };
      text = await file.text();
    }
    const parsed = parseRoster(text);
    if (parsed.errors.some((e) => e.line === 0)) return { error: parsed.errors[0].message };
    if (!parsed.rows.length && !parsed.errors.length) return { error: "Paste a list first" };
    const send = form.get("invite") === "1";
    const lines: NonNullable<AddState["lines"]> = parsed.errors.map((e) => ({ name: `Line ${e.line}`, note: e.message, bad: true }));
    let added = 0;
    for (const r of parsed.rows) {
      try {
        const res = await addRow(c, r, send);
        if (!res.bad) added++;
        lines.push({ name: `${r.first} ${r.last}`, note: res.note, bad: res.bad });
      } catch (e) {
        lines.push({ name: `${r.first} ${r.last}`, note: dbMessage(e), bad: true });
      }
    }
    revalidatePath("/rosters");
    const bad = lines.filter((l) => l.bad).length;
    return { ok: `${added} of ${parsed.rows.length + parsed.errors.length} rows added${bad ? `, ${bad} need attention` : ""}.`, lines };
  } catch (e) {
    return { error: dbMessage(e) };
  }
}

export async function invitePlayer(form: FormData) {
  const me = await requireMe();
  const athlete = form.get("athlete"), team = form.get("team");
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const back = (k: string, v: string) => redirect(`/rosters?${k}=${encodeURIComponent(v)}#t-${team}`);
  if (!me.orgId || !isId(athlete)) back("error", "Pick a player");
  let note = "";
  try {
    const token = newShareToken();
    const [kind] = await asUser(me.id, (q) => q<{ k: string }>("select coach_invite_player($1, $2, $3, $4) k", [me.orgId, athlete, email, shareHash(token)]));
    const [a] = await asUser(me.id, (q) => q<{ first_name: string }>("select first_name from athletes where id = $1", [athlete]));
    await emailRosterInvite({ userId: me.id, coach: me.name, email, kind: kind.k as "parent" | "athlete", first: a?.first_name ?? "Your athlete",
      program: me.programs.find((p) => p.id === me.orgId)?.name ?? "your program", team: null, token });
    note = `Invite sent to ${email}`;
  } catch (e) {
    back("error", dbMessage(e));
  }
  revalidatePath("/rosters");
  back("ok", note);
}
