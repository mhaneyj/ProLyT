// Pasted or uploaded roster lists → rows. Pure, so it can be tested without a database.
export type RosterRow = { line: number; first: string; last: string; birth: string; grad: number | null; position: string; jersey: string; email: string };
export type RosterParse = { rows: RosterRow[]; errors: { line: number; message: string }[] };

export const MAX_IMPORT_ROWS = 150;

const FIELDS: Record<string, string[]> = {
  first: ["first", "firstname", "first name", "given"],
  last: ["last", "lastname", "last name", "surname", "family"],
  name: ["name", "player", "athlete", "fullname", "full name"],
  birth: ["birth", "birthdate", "birth date", "dob", "birthday", "date of birth"],
  grad: ["grad", "gradyear", "grad year", "graduation", "class", "classof", "class of", "year"],
  position: ["position", "pos"],
  jersey: ["jersey", "number", "no", "#", "num"],
  email: ["email", "e-mail", "parent email", "athlete email", "contact"],
};
const DEFAULT_ORDER = ["first", "last", "birth", "grad", "position", "jersey", "email"];

function splitLine(line: string, d: string): string[] {
  const out: string[] = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === d) { out.push(cur.trim()); cur = ""; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/** 2031-09-05, 9/5/2008, 9/5/08, or 09-05-2008 → ISO date, or null. */
export function parseBirth(raw: string): string | null {
  const s = raw.trim();
  let y: number, m: number, d: number, hit: RegExpMatchArray | null;
  if ((hit = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) { y = +hit[1]; m = +hit[2]; d = +hit[3]; }
  else if ((hit = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/))) {
    m = +hit[1]; d = +hit[2]; y = +hit[3];
    if (hit[3].length === 2) y += y <= 26 ? 2000 : 1900;
  } else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z# ]/g, "").trim();
const fieldFor = (h: string) => Object.keys(FIELDS).find((k) => FIELDS[k].includes(norm(h))) ?? null;

export function parseRoster(text: string): RosterParse {
  const lines = text.replace(/\r/g, "").split("\n").map((l, i) => ({ l, line: i + 1 })).filter((x) => x.l.trim());
  const errors: RosterParse["errors"] = [];
  const rows: RosterRow[] = [];
  if (!lines.length) return { rows, errors: [{ line: 0, message: "Paste a list first" }] };
  const d = lines[0].l.includes("\t") ? "\t" : lines[0].l.includes(";") && !lines[0].l.includes(",") ? ";" : ",";

  let cols = DEFAULT_ORDER;
  const head = splitLine(lines[0].l, d);
  const mapped = head.map(fieldFor);
  if (mapped.filter(Boolean).length >= 2 && !head.some((h) => parseBirth(h))) {
    cols = mapped.map((m) => m ?? "skip");
    lines.shift();
  }
  if (lines.length > MAX_IMPORT_ROWS) {
    errors.push({ line: 0, message: `Import up to ${MAX_IMPORT_ROWS} players at a time. Split the list and run it again.` });
    return { rows, errors };
  }
  for (const { l, line } of lines) {
    const cells = splitLine(l, d);
    const get = (k: string) => (cols.indexOf(k) >= 0 ? (cells[cols.indexOf(k)] ?? "").trim() : "");
    let first = get("first"), last = get("last");
    const full = get("name");
    if (full && !first && !last) {
      if (full.includes(",")) { const [a, ...b] = full.split(","); last = a.trim(); first = b.join(",").trim(); }
      else { const parts = full.split(/\s+/); first = parts[0]; last = parts.slice(1).join(" "); }
    }
    if (!first || !last) { errors.push({ line, message: "Needs a first and last name" }); continue; }
    const birthRaw = get("birth");
    const birth = parseBirth(birthRaw);
    if (!birth) { errors.push({ line, message: `${first} ${last}: birth date "${birthRaw}" isn't a date (use 2008-09-05 or 9/5/2008)` }); continue; }
    const gradRaw = get("grad").replace(/^class of\s*/i, "");
    let grad: number | null = null;
    if (gradRaw) {
      const g = /^\d{4}$/.test(gradRaw) ? +gradRaw : /^\d{2}$/.test(gradRaw) ? 2000 + +gradRaw : NaN;
      if (!(g >= 2020 && g <= 2045)) { errors.push({ line, message: `${first} ${last}: graduation year "${gradRaw}" should look like 2027` }); continue; }
      grad = g;
    }
    rows.push({ line, first, last, birth, grad, position: get("position"), jersey: get("jersey").replace(/^#/, ""), email: get("email").toLowerCase() });
  }
  return { rows, errors };
}
