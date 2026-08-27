export type EventCategoryValue =
  | "lecture"
  | "tutorial"
  | "exam"
  | "study"
  | "workout"
  | "meal"
  | "friends"
  | "partner"
  | "personal"
  | "other";

/**
 * Guesses a category from an event title, for events pulled in from Google
 * (which has no category field of its own).
 *
 * Rules are ordered — the first match wins — because titles often contain
 * several signals at once. "שיעור חזרה למבחן" is a review class, not an exam,
 * so tutorial-ish wording is checked before exam wording; and an exam title
 * naming a course must not be mistaken for that course's lecture.
 *
 * Hebrew is matched without the geresh (׳/') since those are typed
 * inconsistently — "מועד א׳" and "מועד א" both appear in real calendars.
 */
const RULES: Array<{ category: EventCategoryValue; patterns: RegExp[] }> = [
  {
    // Review sessions first: they mention the exam but are really classes.
    category: "tutorial",
    patterns: [/שיעור\s*חזרה/, /תרגול/, /תירגול/, /\btutorial\b/i, /\brecitation\b/i],
  },
  {
    category: "exam",
    patterns: [/מועד\s*[אב]/, /מבחן/, /בחינה/, /\bexam\b/i, /\bmidterm\b/i, /\bfinal\b/i],
  },
  {
    category: "lecture",
    patterns: [/הרצאה/, /\blecture\b/i],
  },
  {
    category: "study",
    patterns: [
      /ללמוד/,
      /לימוד/,
      /תרגיל\s*בית/,
      /שיעורי\s*בית/,
      /דף\s*נוסחאות/,
      /חצי\s*יום/,
      /לחזור\s*על/,
      /לוודא\s*הבנה/,
      /\bstudy/i,
      /\bhomework\b/i,
      // Past-exam practice blocks are titled by year + section, e.g.
      // "2022Aa + 2021Bb" or "2019 Aa + Ab + תרגיל בית 9".
      /^\s*20\d{2}\s*[ABab]/,
    ],
  },
  {
    category: "workout",
    patterns: [/יוגה/, /כושר/, /ריצה/, /אימון/, /שחי[יה]/, /פילאטיס/, /\bgym\b/i, /\byoga\b/i, /\brun\b/i, /\bworkout\b/i],
  },
  {
    category: "meal",
    patterns: [/ארוח[הת]/, /בראנץ/, /מסעד/, /צהרי[יי]ם/, /\bbrunch\b/i, /\blunch\b/i, /\bdinner\b/i, /\bbreakfast\b/i, /\bcoffee\b/i],
  },
  {
    category: "friends",
    patterns: [/חבר/, /חתונה/, /יום\s*הולדת/, /מסיב/, /\bwedding\b/i, /\bbirthday\b/i, /\bparty\b/i, /\bmovie\b/i],
  },
  {
    category: "personal",
    patterns: [
      /תספורת/,
      /רופא/,
      /שיננית/,
      /מילואים/,
      /תור\s+ל/,
      /לחדש/,
      /\bdoctor\b/i,
      /\bdentist\b/i,
      /\bhaircut\b/i,
      /\bappointment\b/i,
    ],
  },
];

export function categorizeFromTitle(title: string): EventCategoryValue {
  const t = (title ?? "").replace(/[׳'`]/g, "").trim();
  if (!t) return "other";

  for (const rule of RULES) {
    if (rule.patterns.some((p) => p.test(t))) return rule.category;
  }
  return "other";
}
