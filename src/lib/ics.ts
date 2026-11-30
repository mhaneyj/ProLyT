// One session as an .ics file, so a family can drop it into Apple, Google or Outlook calendar.
const utc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

export function sessionIcs(s: { id: string; title: string; starts_at: string; ends_at: string; location: string | null; org: string }) {
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ProLyt//Schedule//EN", "CALSCALE:GREGORIAN", "BEGIN:VEVENT",
    `UID:${s.id}@prolyt.app`, `DTSTAMP:${utc(new Date())}`, `DTSTART:${utc(new Date(s.starts_at))}`, `DTEND:${utc(new Date(s.ends_at))}`,
    `SUMMARY:${esc(`${s.org}: ${s.title}`)}`, ...(s.location ? [`LOCATION:${esc(s.location)}`] : []),
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n") + "\r\n";
}
