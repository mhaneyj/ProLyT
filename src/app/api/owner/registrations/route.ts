import { NextResponse } from "next/server";
import { requireMe } from "@/lib/auth";
import { asUser } from "@/lib/db";

// A spreadsheet of everyone registered, for the owner to keep or share with coaches.
const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // A leading = + - @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export async function GET() {
  const me = await requireMe();
  if (!me.orgId || !me.perms.includes("roster.manage")) return new NextResponse("Not allowed", { status: 403 });
  const rows = await asUser(me.id, (q) => q<Record<string, unknown>>("select * from program_registrations($1)", [me.orgId]));
  const cols: [string, string][] = [["name", "Athlete"], ["age_at_cutoff", "Age at cutoff"], ["birth_date", "Birth date"], ["grad_year", "Class of"], ["pos", "Position"], ["shirt_size", "Shirt size"],
    ["plan_name", "Plan"], ["plan_status", "Payment status"], ["team", "Team"], ["parent_name", "Parent"], ["parent_email", "Parent email"], ["parent_phone", "Parent phone"], ["registered_at", "Registered"]];
  const csv = [cols.map(([, h]) => h).join(","), ...rows.map((r) => cols.map(([k]) => cell(r[k] instanceof Date ? (r[k] as Date).toISOString().slice(0, 10) : r[k])).join(","))].join("\n");
  return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="registrations.csv"', "cache-control": "no-store" } });
}
