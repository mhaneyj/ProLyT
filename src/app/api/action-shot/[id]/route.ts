import { NextResponse } from "next/server";
import { after } from "next/server";
import { getMe } from "@/lib/auth";
import { asUser, dbMessage } from "@/lib/db";

const isId = (s: string) => /^[0-9a-f-]{36}$/.test(s);

// A coach adds a real action shot for an athlete's card. The family decides whether it's used.
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await getMe();
  if (!me || !isId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!me.features.action_shots) return NextResponse.json({ error: "Coach action shots are switched off for this program" }, { status: 403 });
  const type = (request.headers.get("content-type") ?? "").split(";")[0];
  if (!["image/jpeg", "image/png", "image/webp"].includes(type)) return NextResponse.json({ error: "Use a JPG or PNG photo" }, { status: 415 });
  const buf = Buffer.from(await request.arrayBuffer());
  const real = type === "image/jpeg" ? buf[0] === 0xff && buf[1] === 0xd8
    : type === "image/png" ? buf[0] === 0x89 && buf[1] === 0x50
    : buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP";
  if (!buf.length || !real) return NextResponse.json({ error: "That file isn't a photo" }, { status: 415 });
  let first = "";
  try {
    await asUser(me.id, async (q) => {
      await q("select add_coach_action_shot($1, $2, $3)", [id, buf, type]);
      first = (await q<{ first_name: string }>("select first_name from athletes where id = $1", [id]))[0]?.first_name ?? "";
    });
  } catch (e) {
    return NextResponse.json({ error: dbMessage(e) }, { status: 400 });
  }
  const { pushTo, familyOf } = await import("@/lib/push");
  after(async () => {
    await pushTo(await familyOf(id), { title: `New action shot of ${first}`, body: "A coach sent a photo from practice. Pick it for the card if you like it.", url: `/athlete/${id}/ai-photo`, tag: `shot-${id}` }).catch(() => {});
  });
  return NextResponse.json({ ok: true });
}
