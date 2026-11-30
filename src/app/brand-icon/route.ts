import { NextRequest } from "next/server";
import { brandBySlug, currentOrgSlug } from "@/lib/org";
import { brandIcon, ICON_SIZES } from "@/lib/brand-icon";

// The favicon, home-screen icon and install icons for whichever program (or ProLyt itself) this address belongs to.
export async function GET(req: NextRequest) {
  const asked = Number(req.nextUrl.searchParams.get("s"));
  const size = (ICON_SIZES as readonly number[]).includes(asked) ? asked : 192;
  const brand = await brandBySlug(await currentOrgSlug()).catch(() => null);
  const png = await brandIcon(brand, size);
  return new Response(new Uint8Array(png), {
    headers: {
      "content-type": "image/png",
      // Short, so a new logo shows up soon; the address already differs per program, so there's no mix-up between them
      "cache-control": "public, max-age=300, s-maxage=300",
      vary: "host, x-forwarded-host",
    },
  });
}
