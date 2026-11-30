import { describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { getRewrittenUrl, unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import sharp from "sharp";
import nextConfig from "../next.config";
import { GET } from "../src/app/browser-icon/route";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/org", () => ({
  currentOrgSlug: async () => null,
  brandBySlug: async () => null,
}));

describe("favicon routing", () => {
  it.each([
    "https://prolyt.app/favicon.ico",
    "https://gamefit-loomis.prolyt.app/favicon.ico",
    "https://app.game-fitloomis.com/favicon.ico",
    "https://prolyt.app/favicon.ico?s=192",
  ])("routes %s to the browser icon without changing the host", async (url) => {
    const response = await unstable_getResponseFromNextConfig({ url, nextConfig });
    const expected = new URL(url);
    expected.pathname = "/browser-icon";
    expect(getRewrittenUrl(response)).toBe(expected.href);
  });

  it.each(["", "?s=192"])("serves a 48px PNG even with the original request URL (%s)", async (query) => {
    const response = await GET(new NextRequest(`https://prolyt.app/favicon.ico${query}`));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("vary")).toBe("host, x-forwarded-host");
    const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([48, 48, "png"]);
  });

  it("leaves explicit icon sizes alone", async () => {
    const response = await unstable_getResponseFromNextConfig({
      url: "https://prolyt.app/brand-icon?s=192",
      nextConfig,
    });
    expect(getRewrittenUrl(response)).toBeNull();
  });
});
