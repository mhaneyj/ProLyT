const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const BULLET = /^\s*[-•*]\s+/;
const P = "font-size:15px;line-height:1.55;margin:0 0 14px";

/**
 * The owner's plain text as safe email HTML. A blank line starts a new paragraph; lines that start with "- " become a
 * list (a paragraph may open with one plain line, like "Starting the week of January 11:").
 */
export function announcementHtml(body: string, program: string, appLink?: string) {
  const blocks = body.trim().replace(/\r/g, "").split(/\n\s*\n/).map((block) => {
    const lines = block.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim());
    const lead = BULLET.test(lines[0] ?? "") ? [] : lines.slice(0, 1);
    const rest = lines.slice(lead.length);
    if (rest.length && rest.every((l) => BULLET.test(l))) {
      return (lead.length ? `<p style="${P.replace("14px", "6px")}">${esc(lead[0])}</p>` : "") +
        `<ul style="${P};padding-left:20px">${rest.map((l) => `<li>${esc(l.replace(BULLET, ""))}</li>`).join("")}</ul>`;
    }
    return `<p style="${P}">${lines.map(esc).join("<br>")}</p>`;
  });
  return `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#111">${blocks.join("")}` +
    (appLink ? `<p style="${P};margin-top:22px"><a href="${esc(appLink)}" style="display:inline-block;background:#F8C40A;color:#070707;font-weight:bold;text-decoration:none;padding:10px 16px;border-radius:6px">Questions? Message us in the app</a></p>` +
      `<p style="font-size:12px;color:#888;margin:0">Replies to this email aren't read. Most questions get answered right away in the app.</p>` : "") +
    `<p style="font-size:12px;color:#888;margin-top:24px">Sent by ${esc(program)} to its registered families. Powered by ProLyt</p></div>`;
}
