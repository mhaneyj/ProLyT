// Shared by server and browser code.
export const PERMS = [
  ["sessions.post", "Post their own sessions"],
  ["sessions.manage_all", "Post and edit any coach's sessions"],
  ["roster.manage", "Add and remove athletes from sessions"],
  ["results.log", "Log results and coach notes"],
  ["medical.view", "See allergies and medical notes"],
  ["film.manage", "Add and manage film"],
  ["staff.manage", "Invite and manage coaches"],
  ["billing.manage", "Packages and payments"],
  ["brand.manage", "Program name, logo and colors"],
  ["pay.manage", "Paymaster: set how coaches are paid"],
] as const;
export type Perm = (typeof PERMS)[number][0];
export const FEATURES = [
  ["booking", "Family booking"],
  ["film_uploads", "Video uploads"],
  ["voice", "Voice logging"],
  ["recruiting", "Recruiting profile links"],
  ["payments", "Online payments"],
  ["messaging", "Team messaging"],
  ["age_checks", "Age verification"],
  ["coach_pages", "Coach pages"],
  ["coach_shifts", "Coach shift sign-up"],
  ["debrief", "Coach debrief and skill ratings"],
  ["recaps", "After-practice recaps"],
  ["action_shots", "Coach action shots for cards"],
  ["practice_plans", "Practice plan builder"],
  ["mark_out", "Parents mark out and make-ups"],
  ["lightning", "Lightning hold"],
  ["extra_charges", "Extra session charges"],
  ["weekly_email", "Sunday family email"],
  ["front_desk", "AI front desk for family messages"],
] as const;
export type Features = Record<(typeof FEATURES)[number][0], boolean>;

export const ROLE_DEFAULTS: Record<"owner" | "coach", Perm[]> = {
  owner: PERMS.map(([k]) => k),
  coach: ["sessions.post", "roster.manage", "results.log", "medical.view", "film.manage"],
};

/** Program admin: runs the program day to day (all teams, rosters, sessions, staff) without money or branding. */
export const PROGRAM_ADMIN: Perm[] = ["sessions.post", "sessions.manage_all", "roster.manage", "results.log", "medical.view", "film.manage", "staff.manage"];
export const isProgramAdmin = (perms: string[] | null) => Boolean(perms && PROGRAM_ADMIN.every((p) => perms.includes(p)));

/** Reads permission checkboxes back from a form: null = role defaults. */
export function readPerms(form: FormData): string[] | null {
  if (form.get("preset") === "admin") return [...PROGRAM_ADMIN];
  if (form.get("preset") === "coach") return null;
  if (form.get("defaults") === "on") return null;
  return form.getAll("perm").map(String);
}
