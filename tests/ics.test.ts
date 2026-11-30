import { describe, it, expect } from "vitest";
import { sessionIcs } from "@/lib/ics";

const s = { id: "abc", title: "Lem, Training; Class", starts_at: "2027-01-06T23:30:00.000Z", ends_at: "2027-01-07T00:30:00.000Z", location: "Bayside Fields, Granite Bay", org: "Game-Fit Loomis" };

describe("session .ics", () => {
  const ics = sessionIcs(s);
  it("is a valid single event with CRLF line endings and UTC times", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART:20270106T233000Z");
    expect(ics).toContain("DTEND:20270107T003000Z");
    expect(ics.split("\r\n").every((l) => !l.includes("\n"))).toBe(true);
  });
  it("escapes commas and semicolons so a title cannot break the file", () => {
    expect(ics).toContain("SUMMARY:Game-Fit Loomis: Lem\\, Training\; Class");
    expect(ics).toContain("LOCATION:Bayside Fields\\, Granite Bay");
  });
  it("omits the location line when there is none", () => {
    expect(sessionIcs({ ...s, location: null })).not.toContain("LOCATION");
  });
});
