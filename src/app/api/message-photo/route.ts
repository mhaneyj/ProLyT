import { after, NextResponse } from "next/server";
import { getMe } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";
import { alertThread } from "@/lib/messages";

const MAX = 1_500_000;
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

// Send a photo (with optional words) into a conversation. The phone shrinks it first.
export async function POST(req: Request) {
  const me = await getMe();
  if (!me) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const f = await req.formData().catch(() => null);
  const thread = String(f?.get("thread") ?? ""), body = String(f?.get("body") ?? "");
  const photo = f?.get("photo");
  if (!/^[0-9a-f-]{36}$/.test(thread) || !(photo instanceof File)) return NextResponse.json({ error: "Pick a photo" }, { status: 400 });
  if (!TYPES.has(photo.type) || photo.size > MAX) return NextResponse.json({ error: "Photos must be JPEG, PNG or WebP under 1.5 MB" }, { status: 400 });
  try {
    const buf = Buffer.from(await photo.arrayBuffer());
    await asUser(me.id, (q) => q("select send_message_photo($1, $2, $3, $4)", [thread, body.slice(0, 2000), buf, photo.type]));
  } catch (e) {
    return NextResponse.json({ error: dbMessage(e) }, { status: 400 });
  }
  const current = { proto: (req.headers.get("x-forwarded-proto") ?? "https").split(",")[0].trim(), host: req.headers.get("host") ?? "" };
  after(() => alertThread(thread, me.id, current).catch((e) => console.error("[messages] alert failed", e)));
  return NextResponse.json({ ok: true });
}
