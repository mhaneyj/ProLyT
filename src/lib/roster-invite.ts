import "server-only";
import { headers } from "next/headers";
import { refCode } from "./track";
import { sendAthleteLinkEmail } from "./email";

/** Emails a coach-added player (or their parent) the link to claim the profile. The link row already exists in the database. */
export async function emailRosterInvite(a: { userId: string; coach: string; email: string; kind: "parent" | "athlete"; first: string; program: string; team: string | null; token: string }) {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim();
  const proto = (h.get("x-forwarded-proto") ?? "https").split(",")[0].trim();
  const link = `${proto}://${host}/link/${a.token}?r=${await refCode(a.userId)}`;
  await sendAthleteLinkEmail(a.email, link, a.kind, a.first, a.coach, { program: a.program, team: a.team });
}
