"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { offerNext } from "@/lib/waitlist";
import { notifyPacks } from "@/lib/pack-notices";
import { requireRole } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";
import { notifyExtras } from "@/lib/extras";
import { BOUNDS, METRICS } from "@/lib/domain/metrics";
import { isSkill } from "@/lib/domain/skills";

export type ActionState = { ok?: string; error?: string; values?: { athlete?: string; metric?: string; value?: string } };

export async function checkIn(form: FormData) {
  const me = await requireRole("coach", "owner");
  const session = String(form.get("session"));
  const athlete = String(form.get("athlete"));
  const status = String(form.get("status"));
  if (!["present", "absent", "excused"].includes(status)) return;
  await asUser(me.id, (q) => q("select check_in($1, $2, $3::attendance_status)", [session, athlete, status]));
  if (me.features.extra_charges) after(() => notifyExtras(session).catch((e) => console.error("[extras] notify failed:", e)));
  revalidatePath(`/coach/session/${session}`);
}

const resultSchema = z.object({
  session: z.guid(),
  athlete: z.guid("Pick an athlete"),
  metric: z.string().refine((m) => m in METRICS, "Pick a test"),
  value: z.coerce.number({ error: "Enter a number" }).positive("Enter a number above zero"),
  note: z.string().trim().max(280).optional(),
});

export async function logResult(prev: ActionState, form: FormData): Promise<ActionState> {
  const out = await save(form);
  // Keep athlete and test selected for the next entry; keep the number only if it needs fixing.
  const values = { athlete: String(form.get("athlete") ?? ""), metric: String(form.get("metric") ?? ""), value: out.error ? String(form.get("value") ?? "") : "" };
  return { ...out, values };
}

async function save(form: FormData): Promise<ActionState> {
  const me = await requireRole("coach", "owner");
  const p = resultSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0].message };
  const d = p.data;
  const m = METRICS[d.metric];
  // Guard against obvious typos (e.g. 52.1 for a 5.21 40-yard dash)
  const bounds: Record<string, [number, number]> = { "40yd": [3.8, 9], pro_agility: [3.5, 8], vertical: [5, 50], broad: [30, 150], sled_lb: [20, 1500], bench_reps: [1, 60] };
  const [lo, hi] = bounds[d.metric];
  if (d.value < lo || d.value > hi) return { error: `${m.label} should be between ${lo} and ${hi} ${m.unit}. Check for a typo.` };
  try {
    await asUser(me.id, (q) =>
      q("insert into results (athlete_id, session_id, metric, value, unit, source, note) values ($1,$2,$3,$4,$5,'coach_logged',$6)",
        [d.athlete, d.session, d.metric, d.value, m.unit, d.note || null]));
  } catch (e) {
    return { error: dbMessage(e) };
  }
  revalidatePath(`/coach/session/${d.session}`);
  after(() => notifyPacks(me.id, [d.athlete]));
  return { ok: `Saved ${m.label}: ${d.value} ${m.unit}` };
}

export async function addToSession(form: FormData) {
  const me = await requireRole("coach", "owner");
  const session = String(form.get("session"));
  const athlete = String(form.get("athlete"));
  if (!z.guid().safeParse(athlete).success) return;
  // booking_staff policy: staff of this session's program, athlete connected to it
  await asUser(me.id, (q) => q("insert into session_athletes (session_id, athlete_id) values ($1, $2) on conflict do nothing", [session, athlete]));
  revalidatePath(`/coach/session/${session}`);
}

export async function removeFromSession(form: FormData) {
  const me = await requireRole("coach", "owner");
  const session = String(form.get("session"));
  const athlete = String(form.get("athlete"));
  await asUser(me.id, (q) => q(
    "delete from session_athletes sa where session_id = $1 and athlete_id = $2 and not exists (select 1 from attendance a where a.session_id = sa.session_id and a.athlete_id = sa.athlete_id)",
    [session, athlete]));
  await asUser(me.id, (q) => q("select release_pack_credit($1, $2)", [session, athlete])).catch(() => {});
  await offerNext(session).catch((e) => console.error("[waitlist] offer failed:", e));
  revalidatePath(`/coach/session/${session}`);
}


export type BatchState = { ok?: string; error?: string; bad?: Record<string, string>; values?: Record<string, string> };

/** Quick entry: one test, a number for each athlete, one Save. Blank boxes are skipped. */
export async function saveBatch(_: BatchState, form: FormData): Promise<BatchState> {
  const me = await requireRole("coach", "owner");
  const session = String(form.get("session") ?? "");
  const metric = String(form.get("metric") ?? "");
  const m = METRICS[metric];
  if (!m || (session && !z.guid().safeParse(session).success)) return { error: "Pick a test" };
  const entries = [...form.entries()].filter(([k, v]) => k.startsWith("v:") && String(v).trim() !== "")
    .map(([k, v]) => ({ athlete: k.slice(2), raw: String(v).trim() }));
  const values = Object.fromEntries(entries.map((e) => [e.athlete, e.raw]));
  if (!entries.length) return { error: "Enter at least one number" };
  const [lo, hi] = BOUNDS[metric];
  const bad: Record<string, string> = {};
  for (const e of entries) {
    const n = Number(e.raw.replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) bad[e.athlete] = "Enter a number";
    else if (n < lo || n > hi) bad[e.athlete] = `Check for a typo (${lo}–${hi} ${m.unit})`;
  }
  if (Object.keys(bad).length) return { error: "Fix the highlighted numbers. Nothing was saved yet.", bad, values };
  try {
    await asUser(me.id, async (q) => {
      for (const e of entries) {
        if (!z.guid().safeParse(e.athlete).success) continue;
        await q("insert into results (athlete_id, session_id, metric, value, unit, source) values ($1,$2,$3,$4,$5,'coach_logged')",
          [e.athlete, session || null, metric, Number(e.raw.replace(",", ".")), m.unit]);
      }
    });
  } catch (err) {
    return { error: dbMessage(err), values };
  }
  revalidatePath(session ? `/coach/session/${session}` : "/coach/testing");
  after(() => notifyPacks(me.id, entries.map((e) => e.athlete).filter((a) => z.guid().safeParse(a).success)));
  return { ok: `Saved ${entries.length} ${m.label} result${entries.length > 1 ? "s" : ""}. Families see them now.` };
}

export async function toggleHere(form: FormData) {
  const me = await requireRole("coach", "owner");
  const session = String(form.get("session")), athlete = String(form.get("athlete"));
  const next = form.get("here") === "1" ? "absent" : "present";
  await asUser(me.id, (q) => q("select check_in($1, $2, $3::attendance_status)", [session, athlete, next]));
  if (me.features.extra_charges) after(() => notifyExtras(session).catch((e) => console.error("[extras] notify failed:", e)));
  revalidatePath(`/coach/session/${session}`);
}

export async function allHere(form: FormData) {
  const me = await requireRole("coach", "owner");
  const session = String(form.get("session"));
  await asUser(me.id, async (q) => {
    const rows = await q<{ athlete_id: string }>(`
      select sa.athlete_id from session_athletes sa
      where sa.session_id = $1 and not exists (select 1 from attendance a where a.session_id = $1 and a.athlete_id = sa.athlete_id)`, [session]);
    for (const r of rows) await q("select check_in($1, $2, 'present')", [session, r.athlete_id]);
  });
  if (me.features.extra_charges) after(() => notifyExtras(session).catch((e) => console.error("[extras] notify failed:", e)));
  revalidatePath(`/coach/session/${session}`);
}

const voiceSchema = z.object({
  session: z.guid(),
  metric: z.string().refine((m) => m in METRICS),
  items: z.array(z.object({
    athleteId: z.guid(),
    value: z.number().positive().nullable(),
    note: z.string().trim().max(1000).nullable(),
    focus: z.string().trim().max(200).nullable(),
  })).min(1).max(60),
});

/** Saves what the coach confirmed from a spoken log: results plus notes. */
export async function saveVoice(input: z.infer<typeof voiceSchema>): Promise<{ ok?: string; error?: string }> {
  const me = await requireRole("coach", "owner");
  const p = voiceSchema.safeParse(input);
  if (!p.success) return { error: "Nothing to save yet" };
  const { session, metric, items } = p.data;
  const m = METRICS[metric];
  const [lo, hi] = BOUNDS[metric];
  const off = items.find((i) => i.value !== null && (i.value < lo || i.value > hi));
  if (off) return { error: `Check ${off.value} ${m.unit}: ${m.label} should be ${lo}–${hi} ${m.unit}. Fix it, then save.` };
  let results = 0, notes = 0;
  try {
    await asUser(me.id, async (q) => {
      const [s] = await q<{ org_id: string }>("select org_id from sessions where id = $1", [session]);
      if (!s) throw new Error("Unknown session");
      for (const i of items) {
        if (i.value !== null) {
          await q("insert into results (athlete_id, session_id, metric, value, unit, source) values ($1,$2,$3,$4,$5,'coach_logged')", [i.athleteId, session, metric, i.value, m.unit]);
          results++;
        }
        if (i.note && i.note.length >= 2) {
          await q("insert into coach_notes (athlete_id, org_id, coach_id, session_id, body, focus) values ($1,$2,$3,$4,$5,$6)",
            [i.athleteId, s.org_id, me.id, session, i.note, i.focus || null]);
          notes++;
        }
      }
    });
  } catch (e) {
    return { error: dbMessage(e) };
  }
  revalidatePath(`/coach/session/${session}`);
  after(() => notifyPacks(me.id, items.filter((i) => i.value !== null).map((i) => i.athleteId)));
  const parts = [results ? `${results} result${results > 1 ? "s" : ""}` : null, notes ? `${notes} note${notes > 1 ? "s" : ""}` : null].filter(Boolean);
  return { ok: `Saved ${parts.join(" and ")}. Families see them now.` };
}

/** After-action recap: one note to every athlete checked in, on their record and their family's phone. */
export async function sendRecap(form: FormData) {
  const me = await requireRole("coach", "owner");
  if (!me.features.recaps) return;
  const session = String(form.get("session") ?? "");
  const body = String(form.get("body") ?? "").trim().slice(0, 1000);
  const focus = String(form.get("focus") ?? "").trim().slice(0, 200) || null;
  if (!z.guid().safeParse(session).success || body.length < 2) return;
  const sent = await asUser(me.id, (q) => q<{ athlete_id: string; first_name: string; title: string }>(`
    insert into coach_notes (athlete_id, org_id, coach_id, session_id, body, focus)
    select at.athlete_id, s.org_id, $2, s.id, $3, $4 from attendance at join sessions s on s.id = at.session_id
    where at.session_id = $1 and at.status = 'present' and is_staff(s.org_id)
    returning athlete_id, (select first_name from athletes where id = athlete_id), (select title from sessions where id = $1)`,
    [session, me.id, body, focus]));
  const { pushTo, familyOf } = await import("@/lib/push");
  after(async () => {
    for (const r of sent) {
      await pushTo(await familyOf(r.athlete_id), { title: `${r.first_name}: recap from ${r.title}`, body: focus ? `Focus this week: ${focus}` : body.slice(0, 120),
        url: `/athlete/${r.athlete_id}/progress`, tag: `recap-${session}-${r.athlete_id}` }).catch(() => {});
    }
  });
  revalidatePath(`/coach/session/${session}`);
}

const debriefSchema = z.object({
  session: z.guid(),
  items: z.array(z.object({
    athleteId: z.guid(),
    ratings: z.array(z.object({ skill: z.string().refine((k) => isSkill(k), "Unknown skill"), rating: z.number().int().min(1).max(5) })).max(20),
    note: z.string().trim().max(1000).nullable(),
    focus: z.string().trim().max(200).nullable(),
  })).min(1).max(60),
});

/** Saves the after-practice debrief the coach checked: skill ratings and notes, then tells each family. */
export async function saveDebrief(input: z.infer<typeof debriefSchema>): Promise<{ ok?: string; error?: string }> {
  const me = await requireRole("coach", "owner");
  if (!me.features.debrief) return { error: "The debrief is switched off for this program" };
  const p = debriefSchema.safeParse(input);
  if (!p.success) return { error: "Nothing to save yet" };
  const { session, items } = p.data;
  let ratings = 0, notes = 0;
  const touched: { id: string; first: string }[] = [];
  try {
    await asUser(me.id, async (q) => {
      const [s] = await q<{ org_id: string }>("select org_id from sessions where id = $1", [session]);
      if (!s) throw new Error("Unknown session");
      for (const i of items) {
        for (const r of i.ratings) { await q("select save_skill_rating($1, $2, $3, $4)", [session, i.athleteId, r.skill, r.rating]); ratings++; }
        // A focus with no note still saves: the focus becomes the note's text so nothing the coach said is lost.
        const body = i.note && i.note.length >= 2 ? i.note : i.focus ? `Next focus: ${i.focus}` : null;
        if (body) {
          await q("insert into coach_notes (athlete_id, org_id, coach_id, session_id, body, focus) values ($1,$2,$3,$4,$5,$6)", [i.athleteId, s.org_id, me.id, session, body, i.focus || null]);
          notes++;
        }
        if (i.ratings.length || body) {
          const [a] = await q<{ first_name: string }>("select first_name from athletes where id = $1", [i.athleteId]);
          if (a) touched.push({ id: i.athleteId, first: a.first_name });
        }
      }
    });
  } catch (e) {
    return { error: dbMessage(e) };
  }
  const { pushTo, familyOf } = await import("@/lib/push");
  after(async () => {
    for (const a of touched) await pushTo(await familyOf(a.id), { title: `${a.first}'s coach checked in`, body: "New ratings and notes from practice.", url: `/athlete/${a.id}/progress`, tag: `debrief-${session}-${a.id}` }).catch(() => {});
  });
  revalidatePath(`/coach/session/${session}`);
  const parts = [ratings ? `${ratings} rating${ratings > 1 ? "s" : ""}` : null, notes ? `${notes} note${notes > 1 ? "s" : ""}` : null].filter(Boolean);
  return { ok: parts.length ? `Saved ${parts.join(" and ")} for ${touched.length} ${touched.length === 1 ? "athlete" : "athletes"}. Families can see them now.` : "Nothing to save yet" };
}

/** Lightning hold: pause, back on, or call it off. Every family on the session hears about it right away. */
export async function lightningHold(form: FormData) {
  const me = await requireRole("coach", "owner");
  if (!me.features.lightning) return;
  const session = String(form.get("session")), action = String(form.get("action"));
  if (!/^[0-9a-f-]{36}$/.test(session) || !["hold", "resume", "call"].includes(action)) return;
  // A stale screen (already called off, or the hold already lifted) just refreshes instead of erroring.
  try { await asUser(me.id, (q) => q("select lightning_hold($1, $2)", [session, action])); }
  catch { revalidatePath(`/coach/session/${session}`); return; }
  after(async () => {
    const { pushTo } = await import("@/lib/push");
    const { asService } = await import("@/lib/db");
    const rows = await asService((q) => q<{ uid: string; title: string }>(`
      select distinct u.uid, s.title from sessions s
      cross join lateral (
        select g.user_id uid from session_athletes sa join guardians g on g.athlete_id = sa.athlete_id where sa.session_id = s.id
        union select a.user_id from session_athletes sa join athletes a on a.id = sa.athlete_id where sa.session_id = s.id and a.user_id is not null
        union select c.coach_id from session_coach_claims c where c.session_id = s.id
        union select s.coach_id where s.coach_id is not null) u
      where s.id = $1 and u.uid is not null and u.uid <> $2`, [session, me.id]));
    if (!rows.length) return;
    const t = rows[0].title;
    const m = action === "hold" ? { title: "⚡ Lightning hold", body: `${t} is paused for lightning. Everyone is off the field and safe. We'll update you when it's back on or called off.` }
      : action === "resume" ? { title: "Practice is back on", body: `${t} has restarted after the lightning hold.` }
      : { title: "Practice called off", body: `${t} was called off for lightning. Your athlete gets a make-up session this month.` };
    await pushTo(rows.map((r) => r.uid), { ...m, url: "/schedule", tag: `lightning-${session}` });
  });
  revalidatePath(`/coach/session/${session}`);
}
