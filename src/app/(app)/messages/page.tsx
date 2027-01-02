import Link from "next/link";
import { redirect } from "next/navigation";
import { homeFor, requireMe } from "@/lib/auth";
import { myThreads, threadLabel } from "@/lib/messages";
import { ago } from "@/lib/domain/format";
import { Empty, LinkButton, Title } from "@/components/ui";
import { Icon } from "@/components/icons";
import { LiveRefresh } from "./live";
import { asUser } from "@/lib/db";
import { Notice } from "@/components/ui";
import { EnablePush } from "@/components/enable-push";
import { messageProgram } from "./actions";

export const metadata = { title: "Messages" };

export default async function Inbox({ searchParams }: { searchParams: Promise<{ f?: string; q?: string; sent?: string; skipped?: string; error?: string }> }) {
  const { f = "all", q = "", sent, skipped, error } = await searchParams;
  const me = await requireMe();
  if (!me.features.messaging) redirect(homeFor(me));
  const staff = me.roles.includes("coach") || me.roles.includes("owner");
  const all = await myThreads(me.id);
  // A parent's own kids in active programs: one "Message the program" button each.
  const kids = staff ? [] : await asUser(me.id, (x) => x<{ athlete_id: string; first: string; org_id: string; org: string }>(`
    select a.id athlete_id, a.first_name first, o.id org_id, o.name org from guardians g join athletes a on a.id = g.athlete_id
    join program_athletes pa on pa.athlete_id = a.id and pa.status = 'active' join orgs o on o.id = pa.org_id
    where g.user_id = auth.uid() order by a.first_name`)).catch(() => []);
  const needs = staff ? new Set((await asUser(me.id, (x) => x<{ id: string }>("select threads_needing_reply() id")).catch(() => [])).map((r) => r.id)) : new Set<string>();
  const needle = q.trim().toLowerCase();
  const threads = all.filter((t) => (f === "unread" ? t.unread : f === "reply" ? needs.has(t.id) : true)
    && (!needle || `${threadLabel(t)} ${t.preview ?? ""}`.toLowerCase().includes(needle)));
  const chips: [string, string][] = [["all", "All"], ["unread", `Unread${all.filter((t) => t.unread).length ? ` (${all.filter((t) => t.unread).length})` : ""}`], ...(staff ? [["reply", `Needs reply${needs.size ? ` (${needs.size})` : ""}`] as [string, string]] : [])];
  const multi = new Set(threads.map((t) => t.org_id)).size > 1;
  return (
    <>
      <LiveRefresh every={15000} />
      <Title sub={staff ? "Announcements, team chats and family conversations" : "From your coaches and teams"}>Messages</Title>
      <EnablePush compact why="when a coach or teammate messages you." />
      {sent ? <Notice tone="good">Sent to {sent} {sent === "1" ? "family" : "families"}.{skipped && skipped !== "0" ? ` ${skipped} skipped (not active, or they asked not to be messaged).` : ""}</Notice> : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {kids.length ? (
        <div className="flex flex-col gap-2">
          {kids.map((k) => (
            <form key={`${k.org_id}-${k.athlete_id}`} action={messageProgram}>
              <input type="hidden" name="athlete" value={k.athlete_id} /><input type="hidden" name="org" value={k.org_id} />
              <button className="flex min-h-12 w-full items-center justify-center gap-2 rounded-md bg-gold px-4 font-bold text-on-gold">
                <Icon name="chat" size={18} /> Message {k.org}{kids.length > 1 ? ` about ${k.first}` : ""}
              </button>
            </form>
          ))}
          <p className="text-[12px] text-soft">Questions about practices, plans, the schedule or the app? Ask here instead of emailing. Most get answered right away.</p>
        </div>
      ) : null}
      {staff ? <div className="flex gap-2"><LinkButton href="/messages/new">New message</LinkButton>{me.perms.includes("roster.manage") ? <LinkButton href="/messages/broadcast" kind="ghost">Message several families</LinkButton> : null}</div> : null}
      <form className="flex gap-2" action="/messages">
        <input type="hidden" name="f" value={f} />
        <input name="q" defaultValue={q} placeholder="Search conversations" aria-label="Search conversations" className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 text-[16px]" />
      </form>
      <div className="flex gap-2 overflow-x-auto">
        {chips.map(([k, label]) => (
          <Link key={k} href={`/messages?f=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`} aria-current={f === k ? "page" : undefined}
            className={`flex min-h-11 flex-none items-center rounded-full border px-4 text-sm font-semibold ${f === k ? "border-gold bg-gold text-on-gold" : "border-line bg-panel"}`}>{label}</Link>
        ))}
      </div>
      {all.length === 0 || threads.length === 0 ? (
        <Empty title={all.length ? "Nothing matches" : "No messages yet"}>{staff ? "Post an announcement or message a team." : "When a coach posts, it shows up here."}</Empty>
      ) : (
        <ul className="flex flex-col gap-2">
          {threads.map((t) => (
            <li key={t.id}>
              <Link href={`/messages/${t.id}`} className={`flex items-center gap-3 rounded-xl border p-3.5 hover:border-gold ${t.unread ? "border-gold/60 bg-gold/5" : "border-line bg-panel"}`}>
                <span className={`flex size-11 flex-none items-center justify-center rounded-full ${t.kind === "announcements" ? "bg-gold text-on-gold" : "bg-[#1c1c1c] text-gold"}`}>
                  <Icon name={t.kind === "announcements" ? "star" : t.kind === "team" ? "dashboard" : "chat"} size={20} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={`truncate ${t.unread ? "font-bold" : "font-semibold"}`}>{threadLabel(t)}</span>
                    {t.last_message_at ? <span className="flex-none text-[11px] text-muted">{ago(t.last_message_at)}</span> : null}
                  </span>
                  <span className="block truncate text-[13px] text-muted">{multi ? `${t.org_name} · ` : ""}{t.preview ?? "No messages yet"}</span>
                </span>
                {t.unread ? <span aria-label="Unread" className="size-2.5 flex-none rounded-full bg-gold" /> : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="text-center text-[12px] leading-relaxed text-muted">
        Messages with athletes under 18 always include their parents. Coaches can&apos;t message a minor privately.
      </p>
    </>
  );
}
