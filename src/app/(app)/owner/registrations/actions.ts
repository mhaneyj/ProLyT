"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";
import { AGE_GROUPS, groupForAge, teamForGroup } from "@/lib/registrations";

const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s);
const back = (msg: { ok?: string; error?: string }) => redirect(`/owner/registrations?${msg.ok ? `ok=${encodeURIComponent(msg.ok)}` : `error=${encodeURIComponent(msg.error!)}`}`);

/** Puts one athlete on one team. */
export async function placeAthlete(form: FormData) {
  const me = await requireMe();
  const team = form.get("team"), athlete = form.get("athlete");
  if (!isId(team) || !isId(athlete)) back({ error: "Pick a team first" });
  try {
    await asUser(me.id, (q) => q("select set_team_member($1, $2, true)", [team, athlete]));
  } catch (e) {
    back({ error: dbMessage(e) });
  }
  revalidatePath("/owner/registrations");
  back({ ok: "Placed." });
}

/** Places every unplaced athlete on the team that matches their age on the program's cutoff date. Recomputed here, not taken from the page. */
export async function placeAllSuggested() {
  const me = await requireMe();
  if (!me.orgId) back({ error: "No program" });
  let placed = 0, skipped = 0, waiting = 0;
  try {
    await asUser(me.id, async (q) => {
      const rows = await q<{ athlete_id: string; age_at_cutoff: number; team_id: string | null; placement_gap: string | null }>("select athlete_id, age_at_cutoff, team_id, placement_gap from program_registrations($1)", [me.orgId]);
      const teams = await q<{ id: string; name: string }>("select id, name from teams where org_id = $1 and active", [me.orgId]);
      const over = new Map((await q<{ athlete_id: string; g: string }>("select athlete_id, bracket_override g from program_athletes where org_id = $1 and bracket_override is not null", [me.orgId])).map((o) => [o.athlete_id, o.g]));
      for (const r of rows.filter((x) => !x.team_id)) {
        if (r.placement_gap) { waiting++; continue; }
        const t = teamForGroup(teams, AGE_GROUPS.find((g) => g.key === over.get(r.athlete_id)) ?? groupForAge(r.age_at_cutoff));
        if (!t) { skipped++; continue; }
        await q("select set_team_member($1, $2, true)", [t.id, r.athlete_id]);
        placed++;
      }
    });
  } catch (e) {
    back({ error: dbMessage(e) });
  }
  revalidatePath("/owner/registrations");
  back({ ok: `Placed ${placed} athlete${placed === 1 ? "" : "s"}.${waiting ? ` ${waiting} waiting on a plan and payment.` : ""}${skipped ? ` ${skipped} skipped: create the ${AGE_GROUPS.map((g) => g.name).join(", ")} teams in Settings first.` : ""}` });
}

/** Moves one athlete to a different age bracket for placement ("" puts them back on their own age). */
export async function setBracket(form: FormData) {
  const me = await requireMe();
  const athlete = form.get("athlete"), group = String(form.get("group") ?? "");
  if (!isId(athlete)) back({ error: "Pick an athlete" });
  try {
    await asUser(me.id, (q) => q("select set_bracket_override($1, $2)", [athlete, group || null]));
  } catch (e) {
    back({ error: dbMessage(e) });
  }
  revalidatePath("/owner/registrations");
  back({ ok: group ? `Moved to ${AGE_GROUPS.find((g) => g.key === group)?.name ?? "that bracket"}.` : "Back on their own age bracket." });
}
