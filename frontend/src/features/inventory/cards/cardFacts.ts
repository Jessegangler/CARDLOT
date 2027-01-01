/**
 * What is printed on a card and what shape it is in (blueprint page 7, "Card details" and "Grading"): the one list the
 * add-inventory forms and Card details both show. The names and lengths are the server's
 * (backend/cardlot/routes/card_facts.py).
 */

export type TextFact =
  | "player"
  | "year"
  | "manufacturer"
  | "set_name"
  | "card_number"
  | "insert_name"
  | "variation"
  | "team"
  | "language"
  | "numbered_answer"
  | "print_run"
  | "graded_answer"
  | "grader"
  | "grade"
  | "cert_number"
  | "condition"
  | "notes";
export type FlagFact = "is_rookie" | "is_autographed" | "is_relic" | "is_color_match" | "is_number_match";
export type CardFacts = Record<TextFact, string> & Record<FlagFact, boolean>;

export interface TextFactField {
  name: TextFact;
  label: string;
  maxLength: number;
  placeholder?: string;
  /** Pick from these instead of typing. */
  choices?: string[];
}

export const PLAYER_FIELD: TextFactField = {
  name: "player",
  label: "Player",
  maxLength: 120,
  placeholder: "Comma between several",
};

/** Goes next to the sport, because the sport decides which teams it offers (#484). */
export const TEAM_FIELD: TextFactField = { name: "team", label: "Team", maxLength: 60 };

export const PRINTED_FIELDS: TextFactField[] = [
  { name: "year", label: "Year", maxLength: 10, placeholder: "YYYY or YYYY-YY" },
  { name: "manufacturer", label: "Manufacturer", maxLength: 40 },
  { name: "set_name", label: "Set", maxLength: 80 },
  { name: "card_number", label: "Card number", maxLength: 20 },
  { name: "insert_name", label: "Insert name", maxLength: 80 },
  { name: "variation", label: "Variation / parallel", maxLength: 80, placeholder: "Color or pattern" },
  TEAM_FIELD,
  { name: "language", label: "Language", maxLength: 30, placeholder: "English, Japanese" },
  { name: "numbered_answer", label: "Serial numbered?", maxLength: 3, choices: ["", "Yes", "No"] },
  { name: "print_run", label: "Numbered", maxLength: 20, placeholder: "As printed, with the /" },
];

export const FLAG_FIELDS: { name: FlagFact; label: string }[] = [
  { name: "is_rookie", label: "Rookie (RC)" },
  { name: "is_autographed", label: "Autographed" },
  { name: "is_relic", label: "Patch / relic" },
  { name: "is_color_match", label: "Color match" },
  { name: "is_number_match", label: "Number match" },
];

export const GRADING_FIELDS: TextFactField[] = [
  { name: "graded_answer", label: "Graded?", maxLength: 3, choices: ["", "Yes", "No"] },
  { name: "grader", label: "Graded by", maxLength: 20, choices: ["", "PSA", "Beckett", "SGC", "CGC", "Other"] },
  { name: "grade", label: "Grade", maxLength: 10 },
  { name: "cert_number", label: "Cert number", maxLength: 30 },
  {
    name: "condition",
    label: "Condition (not graded)",
    maxLength: 30,
    choices: ["", "Gem Mint", "Mint", "Near Mint", "Excellent", "Good", "Poor / damaged"],
  },
];

export const NOTES_FIELD: TextFactField = { name: "notes", label: "Notes", maxLength: 500 };

export const TEXT_FACT_FIELDS = [PLAYER_FIELD, ...PRINTED_FIELDS, ...GRADING_FIELDS, NOTES_FIELD];

export const BLANK_FACTS: CardFacts = {
  player: "",
  year: "",
  manufacturer: "",
  set_name: "",
  card_number: "",
  insert_name: "",
  variation: "",
  team: "",
  language: "",
  numbered_answer: "",
  print_run: "",
  is_rookie: false,
  is_autographed: false,
  is_relic: false,
  is_color_match: false,
  is_number_match: false,
  graded_answer: "",
  grader: "",
  grade: "",
  cert_number: "",
  condition: "",
  notes: "",
};

type SomeTextFacts = Partial<Record<TextFact, string>>;

const ONLY_WHEN_GRADED: TextFact[] = ["grader", "grade", "cert_number"];

/** The boxes that the answers rule out (#483), as the server has them (RULED_OUT in backend/cardlot/services/cards.py). */
function ruledOutBy(facts: SomeTextFacts): TextFact[] {
  const ruledOut: TextFact[] = [];
  if (facts.graded_answer === "No") ruledOut.push(...ONLY_WHEN_GRADED);
  if (facts.graded_answer === "Yes") ruledOut.push("condition");
  if (facts.numbered_answer === "No") ruledOut.push("print_run");
  return ruledOut;
}

/** A box the answers rule out. One that holds something anyway stays open, to be cleared by hand. */
export function notApplicable(facts: SomeTextFacts, name: TextFact): boolean {
  return !facts[name] && ruledOutBy(facts).includes(name);
}

/** The boxes that hold something the answers rule out. The card can't be saved until a person settles it. */
export function contradicting(facts: SomeTextFacts): TextFact[] {
  return ruledOutBy(facts).filter((name) => facts[name]?.trim());
}

/** Said in place of a box that is ruled out. */
export const NOT_APPLICABLE = "✕ Not applicable";

/** A title written the way our listings are: "2026 Topps Series 1 - Austin Wells #220 Purple Foil /250 (RC)". */
export function titleFromFacts(facts: CardFacts): string {
  const setHasMaker = facts.set_name.toLowerCase().startsWith(facts.manufacturer.toLowerCase());
  const product = joinWords(facts.year, setHasMaker ? "" : facts.manufacturer, facts.set_name);
  const card = joinWords(
    facts.insert_name,
    facts.player,
    facts.card_number && `#${facts.card_number.replace(/^#/, "")}`,
    facts.variation,
    facts.is_autographed && "Auto",
    facts.is_relic && "Relic",
    facts.print_run,
    facts.is_rookie && "(RC)",
    facts.grader !== "Other" && facts.grader,
    facts.grade,
  );
  return [product, card].filter(Boolean).join(" - ");
}

function joinWords(...words: (string | false)[]): string {
  return words
    .map((word) => (word ? word.trim() : ""))
    .filter(Boolean)
    .join(" ");
}
