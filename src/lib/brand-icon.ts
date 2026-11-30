import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { Brand } from "./org";

const INK = "#070707";
export const ICON_SIZES = [32, 48, 180, 192, 512] as const;

/** ProLyt's own mark: a gold "P" on the app's black. Paths only, so it renders the same with no fonts installed. */
function proLytMark(size: number, color: string) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">` +
      `<rect width="512" height="512" fill="${INK}"/>` +
      `<g transform="translate(-18 0)" fill="${color}"><rect x="170" y="130" width="66" height="252"/>` +
      `<path d="M232 130H300a78 78 0 0 1 0 156H232Z"/></g>` +
      `<path transform="translate(-18 0)" d="M232 178H296a30 30 0 0 1 0 60H232Z" fill="${INK}"/></svg>`,
  );
}

/** The program's uploaded logo (a data URL, a site path or a web address), or null if it can't be read. */
async function readLogo(url: string): Promise<Buffer | null> {
  try {
    if (url.startsWith("data:")) {
      const comma = url.indexOf(",");
      if (comma < 0) return null;
      const body = url.slice(comma + 1);
      return url.slice(0, comma).includes(";base64") ? Buffer.from(body, "base64") : Buffer.from(decodeURIComponent(body));
    }
    if (url.startsWith("/")) return await readFile(path.join(process.cwd(), "public", path.normalize(url).replace(/^(\.\.[/\\])+/, "")));
    if (/^https?:\/\//.test(url)) {
      const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
      return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
    }
  } catch {}
  return null;
}

/** A square PNG icon for the page's program (its own logo), or for ProLyt itself when there's no program. */
export async function brandIcon(brand: Pick<Brand, "logo_url" | "brand_color"> | null, size: number): Promise<Buffer> {
  const logo = brand?.logo_url ? await readLogo(brand.logo_url) : null;
  if (logo) {
    try {
      const inner = Math.round(size * 0.72);
      const fitted = await sharp(logo).resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
      return await sharp({ create: { width: size, height: size, channels: 4, background: INK } })
        .composite([{ input: fitted, gravity: "centre" }]).png().toBuffer();
    } catch {}
  }
  // No logo yet: ProLyt's mark, in the program's color if it has one
  return sharp(proLytMark(size, brand?.brand_color || "#f8c40a")).png().toBuffer();
}
