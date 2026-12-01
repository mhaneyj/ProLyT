const LABELS: Record<string, string> = { youth: "Youth", middle_school: "Middle school", freshman: "Freshman", jv: "JV", varsity: "Varsity", club: "Club", college: "College", adult: "Adult" };
/** A team level as people read it: "middle_school" becomes "Middle school". */
export const levelLabel = (l: string | null | undefined) => (l ? LABELS[l] ?? l.replace(/_/g, " ") : null);
