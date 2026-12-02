import { NextResponse } from "next/server";
import { getMe } from "@/lib/auth";
import { asUser } from "@/lib/db";

// A photo sent in a conversation, for people in that conversation (row-level security decides).
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await getMe();
  if (!me || !/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const [m] = await asUser(me.id, (q) => q<{ mime: string; data: Buffer }>("select mime, data from message_media where id = $1", [id]));
  if (!m) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(m.data), { headers: { "content-type": m.mime, "cache-control": "private, max-age=86400, immutable", "x-content-type-options": "nosniff" } });
}
