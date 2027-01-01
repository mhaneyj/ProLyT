import { describe, it, expect } from "vitest";
import { announcementHtml } from "@/lib/announcement";

describe("announcement email HTML", () => {
  const body = `Hi families,\n\nStarting the week of January 11:\n- Tuesdays and Thursdays, 5:00 to 7:00 PM\n- Wednesdays, 3:30 to 4:30 PM\n\nSee you <soon> & "ready"`;
  const h = announcementHtml(body, "Game-Fit Loomis");
  it("paragraphs, a list with its lead-in line, and escaping", () => {
    expect(h).toContain(">Hi families,</p>");
    expect(h).toContain(">Starting the week of January 11:</p><ul");
    expect(h).toContain("<li>Tuesdays and Thursdays, 5:00 to 7:00 PM</li><li>Wednesdays, 3:30 to 4:30 PM</li></ul>");
    expect(h).toContain("See you &lt;soon&gt; &amp; &quot;ready&quot;");
    expect(h).not.toContain("<soon>");
    expect(h).toContain("Sent by Game-Fit Loomis");
  });
  it("a mixed block stays a paragraph with line breaks", () => {
    expect(announcementHtml("Line one\n- not a list\nLine three", "X")).toContain(">Line one<br>- not a list<br>Line three</p>");
  });
});
