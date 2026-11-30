import { describe, it, expect, vi } from "vitest";
import sharp from "sharp";

vi.mock("server-only", () => ({}));

const px = async (b: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(b).raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i], data[i + 1], data[i + 2]];
};

describe("brand icons", () => {
  it("ProLyt's own address gets ProLyt's mark at the size asked", async () => {
    const { brandIcon } = await import("../src/lib/brand-icon");
    const png = await brandIcon(null, 192);
    const meta = await sharp(png).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([192, 192, "png"]);
    expect(await px(png, 4, 4)).toEqual([7, 7, 7]); // the app's black
    expect((await px(png, 80, 96))[0]).toBeGreaterThan(200); // gold stem of the P
  });
  it("a program's address gets its own logo, centred on black, not ProLyt's mark", async () => {
    const { brandIcon } = await import("../src/lib/brand-icon");
    const red = await sharp({ create: { width: 400, height: 200, channels: 4, background: "#ff0000" } }).png().toBuffer();
    const logo_url = `data:image/png;base64,${red.toString("base64")}`;
    const png = await brandIcon({ logo_url, brand_color: "#123456" }, 192);
    expect(await px(png, 4, 4)).toEqual([7, 7, 7]);
    expect(await px(png, 96, 96)).toEqual([255, 0, 0]);
  });
  it("a program with no logo yet gets the ProLyt mark in its own color", async () => {
    const { brandIcon } = await import("../src/lib/brand-icon");
    const png = await brandIcon({ logo_url: null, brand_color: "#0000ff" }, 192);
    expect((await px(png, 80, 96))[2]).toBeGreaterThan(200);
  });
  it("an unreadable logo falls back to the mark instead of failing", async () => {
    const { brandIcon } = await import("../src/lib/brand-icon");
    const png = await brandIcon({ logo_url: "data:image/png;base64,AAAA", brand_color: "#f8c40a" }, 48);
    expect((await sharp(png).metadata()).width).toBe(48);
  });
});
