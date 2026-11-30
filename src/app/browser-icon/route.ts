import { NextRequest } from "next/server";
import { GET as icon } from "../brand-icon/route";

// Browsers ask for /favicon.ico on their own: answer with this address's icon too.
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  url.searchParams.set("s", "48");
  return icon(new NextRequest(url, { headers: req.headers }));
}
