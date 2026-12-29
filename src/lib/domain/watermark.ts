// "PREVIEW" drawn as lines. The server has no fonts installed, so SVG text came out missing and previews went out unmarked.
const LETTERS: Record<string, string> = {
  P: "M0 10V0H4L6 2V4L4 6H0", R: "M0 10V0H4L6 2V4L4 6H0M3 6L6 10", E: "M6 0H0V10H6M0 5H5",
  V: "M0 0L3 10L6 0", I: "M3 0V10", W: "M0 0L1.5 10L3 4L4.5 10L6 0",
};

export function previewWatermark(w: number, h: number): string {
  const word = "PREVIEW", step = 9, scale = 4;
  const width = (word.length * step - (step - 6)) * scale;
  const d = [...word].map((c, i) => `<path transform="translate(${i * step} 0)" d="${LETTERS[c]}"/>`).join("");
  const rows = [0.25, 0.5, 0.75].map((y) => `<g transform="translate(${(w - width) / 2} ${h * y - 5 * scale}) scale(${scale})">${d}</g>`).join("");
  const layer = (color: string, opacity: number, stroke: number) =>
    `<g fill="none" stroke="${color}" stroke-opacity="${opacity}" stroke-width="${stroke}" stroke-linejoin="round" stroke-linecap="round">${rows}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g transform="rotate(-30 ${w / 2} ${h / 2})">${layer("#000", 0.35, 2.2)}${layer("#fff", 0.6, 1.5)}</g></svg>`;
}
