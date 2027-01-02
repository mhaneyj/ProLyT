import "server-only";
import { ROOT_DOMAIN } from "./site";
import { announcementHtml } from "./announcement";

/** Sends the sign-in email through Resend. Without a key (local dev), prints the link to the server log instead. */
export async function sendSignInEmail(to: string, link: string, code: string, programName: string | null) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM ?? `ProLyt <signin@${ROOT_DOMAIN}>`;
  const who = programName ?? "ProLyt";
  if (!key) {
    if (process.env.VERCEL_ENV === "production") throw new Error("Email isn't set up yet. Add RESEND_API_KEY.");
    console.log(`[sign-in code] ${to} → ${code}`);
    console.log(`[sign-in link] ${to} → ${link}`);
    return;
  }
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111">
      <h1 style="font-size:22px;margin:0 0 12px">Sign in to ${escapeHtml(who)}</h1>
      <p style="font-size:15px;line-height:1.5">Enter this code on the sign-in screen:</p>
      <p style="font-size:40px;font-weight:bold;letter-spacing:10px;margin:16px 0;font-family:Menlo,Consolas,monospace">${code}</p>
      <p style="font-size:14px;color:#555;line-height:1.5">It works once and expires in 15 minutes. On a different device? <a href="${link}" style="color:#111">Sign in with this link instead</a>.</p>
      <p style="font-size:13px;color:#555">If you didn't ask for this, ignore this email. Nobody can sign in without the code.</p>
      <p style="font-size:12px;color:#888">Powered by ProLyt</p>
    </div>`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to, subject: `${code} is your ${who} sign-in code`, html }),
  });
  if (!res.ok) {
    // Show the email service's own reason (e.g. "domain is not verified") so setup problems are obvious.
    let reason = `status ${res.status}`;
    try {
      const body = (await res.json()) as { message?: string; name?: string };
      reason = body.message ?? body.name ?? reason;
    } catch {}
    console.error("[email] Resend refused the sign-in email:", res.status, reason);
    throw new Error(`We couldn't send the email (${reason.slice(0, 160)}).`);
  }
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A parent invite ("approve your athlete's profile") or a login invite for a teen athlete. */
export async function sendAthleteLinkEmail(to: string, link: string, kind: "parent" | "athlete", athleteFirst: string, fromName: string | null,
  roster?: { program: string; team: string | null }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM ?? `ProLyt <signin@${ROOT_DOMAIN}>`;
  const where = roster ? `${roster.program}${roster.team ? ` (${roster.team})` : ""}` : "";
  const subject = roster
    ? (kind === "parent" ? `${athleteFirst} is on the ${where} roster. Approve their ProLyt profile` : `You're on the ${where} roster on ProLyt`)
    : kind === "parent" ? `${athleteFirst} wants you to approve their ProLyt profile` : `${fromName ?? "Your parent"} set up your ProLyt login`;
  const lead = roster
    ? (kind === "parent"
      ? `${escapeHtml(fromName ?? "A coach")} at ${escapeHtml(where)} added ${escapeHtml(athleteFirst)} to the roster on ProLyt. A parent approves the profile first. Nothing is public and no one can message ${escapeHtml(athleteFirst)} until you do.`
      : `${escapeHtml(fromName ?? "Your coach")} at ${escapeHtml(where)} added you to the roster on ProLyt. Open your profile to claim it. No college or recruiter sees anything unless you choose to share it.`)
    : kind === "parent"
    ? `${escapeHtml(athleteFirst)} started an athlete profile on ProLyt and listed you as their parent. Nothing is public and no one can message ${escapeHtml(athleteFirst)} until you approve.`
    : `${escapeHtml(fromName ?? "Your parent")} gave you your own login to your ProLyt athlete profile. Your stats, film and history are already there.`;
  if (!key) {
    if (process.env.VERCEL_ENV === "production") throw new Error("Email isn't set up yet. Add RESEND_API_KEY.");
    console.log(`[athlete link] ${kind} ${to} → ${link}`);
    return;
  }
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111">
      <h1 style="font-size:22px;margin:0 0 12px">${escapeHtml(subject)}</h1>
      <p style="font-size:15px;line-height:1.5">${lead}</p>
      <p style="margin:24px 0"><a href="${link}" style="background:#F8C40A;color:#070707;padding:14px 22px;border-radius:6px;text-decoration:none;font-weight:bold">${kind === "parent" ? "Review and approve" : "Open my profile"}</a></p>
      <p style="font-size:13px;color:#555">The link works for 14 days. If this wasn't meant for you, ignore this email.</p>
      <p style="font-size:12px;color:#888">Powered by ProLyt</p>
    </div>`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to, subject, html }),
  });
  if (!res.ok) throw new Error(`We couldn't send the email (status ${res.status}).`);
}

/** "New message" alert. Never includes the message body (it may be about a minor); the reader signs in to see it. */
export async function sendMessageAlert(to: string, link: string, where: string, from: string, programName: string) {
  const key = process.env.RESEND_API_KEY;
  const sender = process.env.EMAIL_FROM ?? `ProLyt <signin@${ROOT_DOMAIN}>`;
  const subject = `New message in ${where} · ${programName}`;
  if (!key) {
    console.log(`[message alert] ${to} → ${where} from ${from}: ${link}`);
    return;
  }
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111">
      <h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(from)} sent a message</h1>
      <p style="font-size:15px;line-height:1.5">In <b>${escapeHtml(where)}</b> on ${escapeHtml(programName)}.</p>
      <p style="margin:24px 0"><a href="${link}" style="background:#F8C40A;color:#070707;padding:14px 22px;border-radius:6px;text-decoration:none;font-weight:bold">Open the conversation</a></p>
      <p style="font-size:12px;color:#888">You get at most one email per conversation each hour. Mute a conversation from its screen. Powered by ProLyt</p>
    </div>`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: sender, to, subject, html }),
  });
  if (!res.ok) console.error("[email] message alert refused:", res.status);
}

/** An Autopilot follow-up for a family who hasn't turned on phone notifications. */
export async function sendNudgeEmail(to: string, n: { subject: string; heading: string; body: string; link: string; cta: string; program: string }) {
  const key = process.env.RESEND_API_KEY;
  const sender = process.env.EMAIL_FROM ?? `ProLyt <signin@${ROOT_DOMAIN}>`;
  if (!key) {
    console.log(`[nudge email] ${to} → ${n.subject} | ${n.link}`);
    return;
  }
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111">
      <h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(n.heading)}</h1>
      <p style="font-size:15px;line-height:1.5">${escapeHtml(n.body)}</p>
      <p style="margin:24px 0"><a href="${n.link}" style="background:#F8C40A;color:#070707;padding:14px 22px;border-radius:6px;text-decoration:none;font-weight:bold">${escapeHtml(n.cta)}</a></p>
      <p style="font-size:12px;color:#888">From ${escapeHtml(n.program)}. Turn on phone notifications in the app to get these there instead. Powered by ProLyt</p>
    </div>`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: sender, to, subject: n.subject, html }),
  });
  if (!res.ok) console.error("[email] nudge refused:", res.status);
}

/** Monthly progress report for a parent. */
export async function sendReportEmail(to: string, r: { headline: string; summary: string; tests: { label: string; now: string; change: string; pr: boolean }[]; link: string; program: string; sponsor?: string | null }) {
  const key = process.env.RESEND_API_KEY;
  const sender = process.env.EMAIL_FROM ?? `ProLyt <signin@${ROOT_DOMAIN}>`;
  if (!key) {
    console.log(`[report email] ${to} → ${r.headline} | ${r.link}`);
    return;
  }
  const rows = r.tests.map((t) => `<tr><td style="padding:8px 0;border-top:1px solid #eee">${escapeHtml(t.label)}<br><span style="font-size:12px;color:${t.pr ? "#1a7f37" : "#888"}">${escapeHtml(t.change)}</span></td><td style="padding:8px 0;border-top:1px solid #eee;text-align:right;font-weight:bold;font-size:18px">${escapeHtml(t.now)}</td></tr>`).join("");
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111">
      <p style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#b08900;margin:0 0 8px">Monthly report · ${escapeHtml(r.program)}</p>
      <h1 style="font-size:22px;margin:0 0 8px">${escapeHtml(r.headline)}</h1>
      <p style="font-size:15px;color:#444;margin:0 0 16px">${escapeHtml(r.summary)}</p>
      ${rows ? `<table style="width:100%;border-collapse:collapse;font-size:15px">${rows}</table>` : ""}
      <p style="margin:24px 0"><a href="${r.link}" style="background:#F8C40A;color:#070707;padding:14px 22px;border-radius:6px;text-decoration:none;font-weight:bold">See the full report</a></p>
      ${r.sponsor ? `<p style="font-size:13px;color:#444;border-top:1px solid #eee;padding-top:12px;margin:0 0 8px">This report is presented by <strong>${escapeHtml(r.sponsor)}</strong>. Thank you for supporting ${escapeHtml(r.program)}.</p>` : ""}
      <p style="font-size:12px;color:#888">Sent on the 1st of each month. Powered by ProLyt</p>
    </div>`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: sender, to, subject: r.headline, html }),
  });
  if (!res.ok) console.error("[email] report refused:", res.status);
}

/** Age/grade check result. No document details in email. */
export async function sendAgeCheckEmail(to: string, first: string, approved: boolean, note: string | null, link: string) {
  const key = process.env.RESEND_API_KEY;
  const sender = process.env.EMAIL_FROM ?? `ProLyt <signin@${ROOT_DOMAIN}>`;
  const subject = approved ? `${first}'s age is verified on ProLyt` : `${first}'s document needs another try`;
  if (!key) { console.log(`[age check] ${to} → ${approved ? "approved" : "rejected"}: ${link}`); return; }
  const body = approved
    ? `<p style="font-size:15px;line-height:1.5">${escapeHtml(first)} now has a <b>✓ Age verified</b> badge that works at every ProLyt event. The document you sent has been deleted.</p>`
    : `<p style="font-size:15px;line-height:1.5">The reviewer couldn't verify the document${note ? `: <i>${escapeHtml(note)}</i>` : ""}. It has been deleted. Please upload a clear photo again.</p>`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111">
    <h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(subject)}</h1>${body}
    <p style="margin:24px 0"><a href="${link}" style="background:#F8C40A;color:#070707;padding:14px 22px;border-radius:6px;text-decoration:none;font-weight:bold">Open ProLyt</a></p></div>`;
  const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ from: sender, to, subject, html }) });
  if (!res.ok) console.error("[email] age check refused:", res.status);
}

/** The Sunday family email: the week in a few lines, from the program. */
export async function sendWeeklyEmail(to: string, w: { subject: string; summary: string; pbs: string[]; tests: string[]; notes: string[]; next: string[]; makeups: string | null; link: string; program: string }) {
  const key = process.env.RESEND_API_KEY;
  const sender = process.env.EMAIL_FROM ?? `ProLyt <signin@${ROOT_DOMAIN}>`;
  if (!key) {
    console.log(`[weekly email] ${to} → ${w.subject} | ${w.link}`);
    return;
  }
  const list = (title: string, items: string[], color = "#111") => items.length
    ? `<p style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#888;margin:20px 0 6px">${escapeHtml(title)}</p>${items.map((i) => `<p style="font-size:15px;line-height:1.5;margin:0 0 6px;color:${color}">${escapeHtml(i)}</p>`).join("")}` : "";
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111">
      <p style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#b08900;margin:0 0 8px">This week · ${escapeHtml(w.program)}</p>
      <h1 style="font-size:22px;margin:0 0 8px">${escapeHtml(w.subject)}</h1>
      <p style="font-size:15px;color:#444;margin:0">${escapeHtml(w.summary)}</p>
      ${list("Personal bests", w.pbs, "#1a7f37")}
      ${list("Tested", w.tests)}
      ${list("From the coaches", w.notes)}
      ${list("Booked next week", w.next)}
      ${w.makeups ? `<p style="font-size:14px;color:#444;margin:16px 0 0">${escapeHtml(w.makeups)}</p>` : ""}
      <p style="margin:24px 0"><a href="${w.link}" style="background:#F8C40A;color:#070707;padding:14px 22px;border-radius:6px;text-decoration:none;font-weight:bold">See the week</a></p>
      <p style="font-size:12px;color:#888">Sent Sunday evenings. Powered by ProLyt</p>
    </div>`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: sender, to, subject: w.subject, html }),
  });
  if (!res.ok) console.error("[email] weekly refused:", res.status);
}

/**
 * One announcement to many families: one email per address (nobody sees anyone else's), through Resend's batch
 * endpoint, 100 at a time. Returns how many Resend accepted.
 */
export async function sendAnnouncement(to: string[], subject: string, body: string, program: string, replyTo: string | null, appLink?: string) {
  const key = process.env.RESEND_API_KEY;
  const address = (process.env.EMAIL_FROM ?? `ProLyt <signin@${ROOT_DOMAIN}>`).match(/<([^>]+)>/)?.[1] ?? `signin@${ROOT_DOMAIN}`;
  const from = `${program.replace(/[<>"]/g, "")} <${address}>`;
  if (!key) {
    if (process.env.VERCEL_ENV === "production") throw new Error("Email isn't set up yet. Add RESEND_API_KEY.");
    for (const t of to) console.log(`[announcement] ${t} → ${subject}`);
    return to.length;
  }
  const html = announcementHtml(body, program, appLink);
  const text = appLink ? `${body}\n\nQuestions? Message us in the app: ${appLink}\n(Replies to this email aren't read.)` : body;
  let ok = 0;
  for (let i = 0; i < to.length; i += 100) {
    const chunk = to.slice(i, i + 100);
    const res = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(chunk.map((t) => ({ from, to: t, subject, html, text, ...(replyTo ? { reply_to: replyTo } : {}) }))),
    });
    if (res.ok) ok += chunk.length;
    else console.error("[email] announcement batch refused:", res.status, await res.text().catch(() => ""));
  }
  return ok;
}
