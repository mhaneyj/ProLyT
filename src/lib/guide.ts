// The in-app guide. One source for the Guide page and the Ask ProLyt bot, so they never disagree.
// Keep each topic short and true to what the app does today.
// RULE: every change that ships or alters a feature updates its topic here in the same commit. Never leave the guide behind.

export type Role = "family" | "coach" | "owner";
export type Topic = { id: string; title: string; roles: Role[]; summary: string; steps: string[]; href?: string; linkLabel?: string };

export const GUIDE: Topic[] = [
  // ---------- Families ----------
  { id: "book", title: "Book a session", roles: ["family"], href: "/schedule", linkLabel: "Open Schedule",
    summary: "Book group sessions for your athlete from the Schedule tab.",
    steps: ["Open Schedule and find the session.", "Tap Book next to your athlete's name. Tap again to cancel.", "Your plan may include a set number of sessions a week. Extra ones can be booked or paid for if your program allows it."] },
  { id: "waitlist", title: "Full session? Join the waitlist", roles: ["family"], href: "/schedule", linkLabel: "Open Schedule",
    summary: "A full free session shows Join waitlist. When a spot opens, the next family in line gets it held for 2 hours.",
    steps: ["Tap Join waitlist on the full session. You see your place in line.", "When a spot opens you get a notification and the spot is held for you, up to 2 hours (never later than 30 minutes before the session).", "Open Schedule and tap Book before the hold ends. If you don't, it moves to the next family.", "Tap Leave to get out of the line."] },
  { id: "packs", title: "Session packs and credits", roles: ["family"], href: "/schedule", linkLabel: "See packs",
    summary: "A pack is a bundle of sessions you buy once and spend on paid sessions and extra sessions. Credits are shared across your athletes in that program.",
    steps: ["Open Schedule. If your program sells packs you see Save with a pack. Tap the price to pay securely with Stripe.", "On a paid session your athlete is eligible for, tap Use 1 credit instead of paying again.", "A pack can cover sessions only up to a price the program sets, and it expires after a set number of days. You get a reminder a week before.", "If a coach takes your athlete off a session you booked with a credit, the credit comes back."] },
  { id: "card", title: "The Player Card", roles: ["family"], href: "/family", linkLabel: "Go to Home",
    summary: "Your athlete's card shows an overall rating (OVR) built only from verified tests and coach ratings. It can't be bought.",
    steps: ["Open your athlete from Home, then Player Card.", "Tap the card to flip it for the back: tests, ranks and challenges.", "OVR needs at least 3 verified attributes. More tests and coach ratings fill it in.", "ProLyt+ unlocks the full attribute view."] },
  { id: "card-info", title: "Edit what prints on the card", roles: ["family"], summary: "A parent or the athlete sets position, jersey number, team name, class year and hometown. Ratings and stats are never editable.",
    steps: ["Open the Player Card and tap Edit card info.", "Type your changes. The card preview updates as you type.", "Tap Save card info. Leave team or number blank and the card uses the program's.", "To change the photo, go to the athlete's profile."] },
  { id: "packs-rip", title: "Card packs and the binder", roles: ["family"], summary: "Every card your athlete earns arrives as a pack to open. Opened cards fill a 12-slot binder.",
    steps: ["When a coach logs results or your athlete hits a milestone, a pack can appear. Look for the packs banner on Home or the Player Card.", "Tap it to open the pack. Tap to reveal the card.", "The binder shows what's collected and a hint for each locked slot.", "Packs are earned, never sold."] },
  { id: "goals", title: "Coach-set goals", roles: ["family"], summary: "A coach can set up to 3 goals for your athlete, like a 40-yard dash target. Only your family and the coaches who test your athlete can see them.",
    steps: ["Open your athlete, then Progress, then Goals.", "You see the target, where your athlete is now and a progress bar.", "Goals never appear on cards, share links or boards."] },
  { id: "rankings", title: "Power Rankings (Arena)", roles: ["family", "coach"], href: "/feed?tab=rankings", linkLabel: "Open Rankings",
    summary: "The Arena tab's Rankings show a Top 10 by sport, age level and position, from verified tests and coach ratings.",
    steps: ["Open Arena, then Rankings. Pick sport, age level and position.", "A board shows once at least 3 athletes in that group have a rating.", "Names show only for athletes 13 and older whose parent turned it on. Everyone else shows as Player. Athletes under 13 always show as Player.", "A parent can switch their athlete's name on or off under Your athletes.", "Tap Save the Top 10 card to download the board as an image."] },
  { id: "arena", title: "Arena: Following and Everyone", roles: ["family", "coach"], href: "/feed?tab=following", linkLabel: "Open Arena",
    summary: "Arena also has a feed of posts from athletes you follow (Following) and from the program (Everyone).", steps: ["Open Arena and switch tabs at the top.", "Follow athletes from Find athletes.", "Post updates and give Props on others' posts."] },
  { id: "ai-photo", title: "AI action shot", roles: ["family"], summary: "A parent can turn a regular photo into a stylized action shot for the card. It always needs a parent's consent and approval.",
    steps: ["Open Player Card, then AI action shot.", "A parent gives consent once. You can turn it off any time.", "Make a shot, then choose Use on card, Discard or Use real photo.", "There is a monthly limit on shots."] },
  { id: "report", title: "Monthly report", roles: ["family"], summary: "Each month families get a short progress report by email, also available inside the app.", steps: ["Open your athlete, then Progress, then Last month's report."] },
  { id: "plans", title: "Plans and ProLyt+", roles: ["family"], href: "/plus", linkLabel: "See ProLyt+",
    summary: "Your program may offer monthly plans (sessions per week). ProLyt+ is the optional upgrade that unlocks the full card view.", steps: ["Your program sets up its plans. If you are not sure what yours includes, ask your coach.", "ProLyt+ is offered from the Player Card and the ProLyt+ page."] },
  { id: "messages", title: "Message your coaches", roles: ["family"], href: "/messages", linkLabel: "Open Messages",
    summary: "Questions about sessions, schedule or your athlete go to the coaches through Messages. For athletes under 18, parents are always in the conversation.",
    steps: ["Open Messages and tap a conversation, or reply when a coach writes you. You get a phone notification if you turned them on, and an email if you haven't opened it.", "Tap the camera to send a photo. Web links in messages are tappable.", "Mute emails for a conversation from the top of the thread.", "Parents can block a coach from messaging their child from the thread (Who can message). Anyone can report a message."] },
  { id: "age-upload", title: "Upload proof of age", roles: ["family"], summary: "Programs check age to place athletes in the right bracket. A parent uploads a photo of a birth certificate or passport and the program reviews it.",
    steps: ["Open your athlete's profile and find the age check.", "Take or choose a clear, flat photo with the whole page and the date of birth visible.", "The program staff review it. You get an email when it's approved, or a note on what to fix."] },
  { id: "family-plans", title: "Choose a plan or add a class", roles: ["family"], href: "/family", linkLabel: "Go to Home",
    summary: "Each plan has a monthly price and may be limited by grade or seats. A class plan can be added on top of a main plan.",
    steps: ["Open your athlete from Home and tap Choose a plan.", "Plans that don't fit your athlete's grade or are full show why.", "Billing starts on the program's start date, not today. A one-time registration fee is charged at checkout.", "To change or stop a plan, ask the program. Staff can add or end plans for you."] },

  { id: "mark-out", title: "Can't make it? Mark your athlete out", roles: ["family"], href: "/schedule?view=mine", linkLabel: "My bookings",
    summary: "Tell the coaches before a session and get a make-up to use the same month. Sessions don't roll over to the next month; a no-show without notice gets no make-up.",
    steps: ["Open Schedule, My bookings.", "Tap Can't make it on the session, add a reason if you like, and confirm.", "Come to any other session this month; the make-up covers it.", "Plans changed? Tap Can make it now before the session starts."] },
  { id: "privacy", title: "Privacy for young athletes", roles: ["family", "coach", "owner"], summary: "Athletes under 13 have no login of their own and are never named on public boards. Parents control sharing.",
    steps: ["Only the family and the coaches who work with an athlete see their card and goals.", "Boards name only athletes 13 and older whose parent opted in.", "School is visible only to the athlete's program coaches."] },

  // ---------- Coaches ----------
  { id: "coach-start", title: "Get set up and get paid", roles: ["coach"], href: "/coach/start", linkLabel: "Open Get set up",
    summary: "New coaches finish a short setup. Contractor coaches add their bank on Stripe's secure page to get paid weekly.",
    steps: ["Open your invite link and sign in.", "On Get set up, tap Set up payouts and finish Stripe's form (about 5 minutes). ProLyt never sees your bank details.", "Pay for coaching sessions pays out weekly on Fridays.", "Employee coaches are paid through the program's payroll, with nothing to set up."] },
  { id: "checkin", title: "Run a session: check in and log results", roles: ["coach"], href: "/coach", linkLabel: "Open Today",
    summary: "Today shows your current session. Check kids in, then log results or notes.",
    steps: ["Open Today and tap Check in.", "Tap each kid, or All here.", "Log a result with the number pad, or in batch for the whole group.", "You can add a coach note that goes to the family.", "Mark a kid absent so the family gets a rebook nudge the next day."] },
  { id: "testing", title: "Testing Day", roles: ["coach"], href: "/coach/testing", linkLabel: "Open Testing Day",
    summary: "Pick the stations and the group, enter numbers for everyone, and cards, ranks and challenges update.", steps: ["Open Testing Day from Today.", "Pick the test and the group.", "Enter numbers. Obvious typos are flagged before anything saves.", "Save. Families can see results right away."] },
  { id: "roster-board", title: "Roster board", roles: ["coach"], href: "/coach/roster", linkLabel: "Open Roster board",
    summary: "Every athlete with OVR, position rank, days since last test, attendance and unopened packs. Sort by who needs a test.", steps: ["Open Roster board from Today.", "Sort by Needs test, Top OVR or A to Z.", "Tap Goals on a row to set a goal.", "Tap Start Testing Day to test the kids who are due."] },
  { id: "coach-goals", title: "Set a goal for an athlete", roles: ["coach"], summary: "Pick a test, a target number, an optional date and a short note. Up to 3 goals per athlete. Families see them; the public doesn't.", steps: ["From the Roster board tap Goals on the athlete.", "Choose the test and enter the target.", "Save. Setting a new target for the same test replaces the old one."] },
  { id: "coach-waitlist", title: "Removing a kid from a session", roles: ["coach"], summary: "If you remove an athlete from a full session, the next family on the waitlist is offered the spot. A pack credit used for that session returns to the family.", steps: ["Open the session and remove the athlete.", "ProLyt offers the freed spot to the next family automatically."] },

  // ---------- Owners ----------
  { id: "owner-practice", title: "Build practice plans", roles: ["owner"], href: "/owner/practice", linkLabel: "Open Practice plans",
    summary: "Build the night in blocks with minutes, who each block is for, drills and a focus. Save a template, then use it on many nights at once.",
    steps: ["Open Practice plans and tap New template.", "Edit the blocks: minutes, who it's for, drills (tap to add) and a coaching point.", "Save the template, check the nights below it, and tap Use on these nights. It's published right away.", "Tap a single night to change its focus and publish just that night.", "Coaches get a notification and see the whole night with their own block marked."] },
  { id: "owner-extras", title: "Extra sessions past a plan", roles: ["owner"], href: "/owner/extras", linkLabel: "Open Extra sessions",
    summary: "Kids are never turned away. When a kid trains more than their plan covers in a week, a make-up credit covers it first, the first extra in 90 days is free, and after that you charge or waive.",
    steps: ["Set your extra session price (Game-Fit: $50).", "Coaches check kids in like normal.", "Open Extra sessions and tap Charge to use the card on file, or Waive.", "Nothing is charged until you tap Charge. Put the extra session rule in your registration terms."] },
  { id: "owner-shifts", title: "Set up coach shifts", roles: ["owner"], href: "/owner/shifts", linkLabel: "Open Coach shifts",
    summary: "Add coach slots to the sessions that need coaches, by position. Coaches claim them; each coach on a session is paid for it.",
    steps: ["Post the month's sessions first.", "On Coach shifts, check the sessions, pick a position and how many coaches it needs (2 by default).", "Repeat for each position and each 7v7 team.", "Coaches claim slots on Pick shifts. Watch the open count and fill gaps.", "Remove a coach any time. Coaches can drop up to 24 hours before."] },
  { id: "coach-lightning", title: "Lightning hold", roles: ["coach", "owner"], summary: "Rain doesn't stop practice; lightning does. One tap tells every family on the session.",
    steps: ["Open the session and tap Lightning hold, then Start hold. Everyone off the field.", "Wait 30 minutes after the last strike, then tap Back on.", "Or tap Call it off. Every booked athlete gets a make-up credit."] },
  { id: "coach-shifts", title: "Pick your shifts", roles: ["coach"], href: "/coach/shifts", linkLabel: "Open Pick shifts",
    summary: "Claim the practices and camps you'll coach, by position. Claim one night or a whole month at once.",
    steps: ["Open Pick shifts from Today.", "Tap Claim on a night, or Claim the month for your position.", "Drop a shift up to 24 hours before if plans change; after that, tell the program owner.", "You're credited your session pay once the first kid is checked in. It pays out Friday."] },
  { id: "owner-packs", title: "Create session packs", roles: ["owner"], href: "/owner/packs", linkLabel: "Open Session packs",
    summary: "Create prepaid bundles, like 10 sessions, with a price, an expiry and an optional per-session price cap.", steps: ["Open Settings, then Session packs.", "Enter a name, number of sessions, price and days it's good for.", "Optionally set Covers sessions up to to protect higher-priced sessions.", "Turn a pack off any time. Families who already bought keep their credits."] },
  { id: "owner-payouts", title: "Payments and coach payouts", roles: ["owner"], summary: "Families pay through Stripe. Contractor coaches are paid weekly from their earnings. Employee coaches go through your payroll.", steps: ["Connect Stripe from your billing settings.", "Invite coaches and mark them contractor or employee.", "Contractor coaches finish payout setup on their Get set up page."] },
  { id: "owner-registrations", title: "Place athletes in age brackets", roles: ["owner"], href: "/owner/registrations", linkLabel: "Open Registrations",
    summary: "Registrations suggests a bracket (Youth, Middle, High School) from each athlete's age on the program's cutoff date, and places them on the matching team.",
    steps: ["Open Registrations and filter by bracket.", "Tap Place all by age to put everyone on their suggested team, or place one athlete at a time.", "To move a young athlete up (or down) a bracket, use the Bracket menu on their card and Save. It shows Moved up from the natural bracket and carries into Place all. Their birth date and age check don't change.", "To move someone to a different team or remove them, use Rosters."] },
  { id: "owner-age-checks", title: "Review age documents", roles: ["owner"], href: "/owner/age-checks", linkLabel: "Open Age checks",
    summary: "Parents upload a birth certificate or passport. You approve it, or send it back with a note.",
    steps: ["Open Age checks. The document previews large; use Open full size to zoom.", "Approve if the name and date of birth match the athlete's profile.", "To send it back, write what to fix. The family is emailed."] },
  { id: "owner-members", title: "Plans and payment on an athlete", roles: ["owner"], summary: "On any athlete's profile, the Plans and payment panel shows what they're on and lets you add a plan at no charge or end a comped plan.",
    steps: ["Open the athlete's profile (from Registrations, Rosters or Messages).", "Under Plans and payment, pick a plan and tap Add. It is free to the family, can be outside the plan's grade range (a play-up), and is recorded in the audit log.", "Tap End to remove a plan. If it is billed through Stripe, cancel the subscription in Stripe first. ProLyt won't mark it ended while Stripe could still charge.", "To change what a family pays, change their subscription in Stripe. Scholarships (A2E) go through Coverage."] },
  { id: "owner-plan-members", title: "See who is in each plan", roles: ["owner"], href: "/owner/plans", linkLabel: "Open Training plans",
    summary: "Each plan (Elite, Lem's Class, Starter and so on) has a member list with status, grade, billing and parent contact.",
    steps: ["Open Settings, then Training plans.", "Tap the family count on a plan, like 12 families.", "You see every athlete on it, marked paid, unpaid or payment failed, and whether they are billed or comped. Tap a name for their profile.", "Tap Message these families to send everyone on that plan one message."] },
  { id: "owner-duplicates", title: "Remove a duplicate athlete", roles: ["owner"], href: "/owner/duplicates", linkLabel: "Open Duplicates",
    summary: "If a child was added twice, Registrations shows a Review banner. Keep the right record and remove the copy.",
    steps: ["Open Registrations and tap the duplicates banner, or open Duplicates directly.", "Each pair shows when it was added, its plan and its parent. The copy paying through Stripe is marked and can't be removed.", "On the copy to remove, tick the box and tap Remove this copy. The parents, messages, age check, application and medical notes move to the record you keep.", "A copy with sessions, results, payments or other history can't be removed this way, and neither can either one if both are paying. Ask support to merge them.", "Parents can't create a second copy of a child they already added: adding the same name and birth date opens the existing athlete."] },
  { id: "owner-coverage", title: "Scholarships and free coverage", roles: ["owner"], href: "/owner/coverage", linkLabel: "Open Coverage",
    summary: "Grant an athlete or a team free coverage (for example an A2E scholarship) so they aren't billed, and end it any time.", steps: ["Open Coverage.", "Pick the athlete or team, a reason and who funds it.", "End the coverage to start billing again."] },
  { id: "owner-messaging", title: "Message families, one or many", roles: ["owner", "coach"], href: "/messages", linkLabel: "Open Messages",
    summary: "Coaches and owners can message one family from their profile, post announcements, or chat with a team. Owners can also message several families at once.",
    steps: ["One family: open the athlete's profile and tap Message and family. Minors' parents are in the thread. Under your last message you see Seen by or Delivered, not opened yet.", "Several families (owners): Messages, then Message several families. Pick a group (Everyone, Unpaid, a plan or a team), untick anyone, write once with {first_name} or {full_name}, check the preview and send. Each family gets its own private thread.", "Save a message as a template when you send it. Templates appear as chips on the broadcast page and above the reply box.", "Inbox filters: Unread and Needs reply (a family wrote last and no one answered). Search finds a conversation by name or text.", "Families who blocked a coach, or aren't active in the program, are skipped and counted."] },
  { id: "owner-sponsor", title: "Sponsors on cards and reports", roles: ["owner"], href: "/owner/sponsor", linkLabel: "Open Sponsor",
    summary: "Add a sponsor name that prints as Presented by on cards and monthly reports. The sponsor pays the program, never the athlete.", steps: ["Open Owner tools, then Sponsor.", "Enter the name. A printable one-pager for sponsors is linked there."] },
];

export const forRole = (role: Role) => GUIDE.filter((t) => t.roles.includes(role) || (role === "owner" && t.roles.includes("coach")));
export const roleOf = (roles: string[]): Role => (roles.includes("owner") ? "owner" : roles.includes("coach") ? "coach" : "family");

/** The guide as plain text, for the bot's context. */
export function guideText(role: Role) {
  return forRole(role).map((t) => `## ${t.title}${t.href ? ` (${t.href})` : ""}\n${t.summary}\n${t.steps.map((s) => `- ${s}`).join("\n")}`).join("\n\n");
}

const STOP = new Set("the a an and or of to in on for is are can do does how i my me we you your it this that with what when where why".split(" "));
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));

/** Best-matching topics for a question. Used when the bot is off and to attach links to bot answers. */
export function findTopics(question: string, role: Role, n = 2): Topic[] {
  const q = new Set(words(question));
  if (!q.size) return [];
  return forRole(role)
    .map((t) => {
      const title = new Set(words(t.title)); const body = new Set(words(`${t.summary} ${t.steps.join(" ")}`));
      let score = 0;
      for (const w of q) { if (title.has(w)) score += 3; else if (body.has(w)) score += 1; }
      return { t, score };
    })
    .filter((x) => x.score >= 2).sort((a, b) => b.score - a.score).slice(0, n).map((x) => x.t);
}
