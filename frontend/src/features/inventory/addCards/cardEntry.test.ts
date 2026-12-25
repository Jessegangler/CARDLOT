import { describe, expect, it } from "vitest";
import { emptyBatch, shareWithRows } from "../bulkAddLogic";
import { BLANK_FACTS, titleFromFacts } from "../cards/cardFacts";
import {
  applyReading,
  changeFact,
  changeSport,
  changeTitle,
  entryProblems,
  newEntry,
  inPictureOrder,
  keepTeam,
  pairSides,
  placeScans,
  purchaseCard,
  startReading,
  type CardReading,
} from "./cardEntryLogic";

const picture = (name: string) => new File(["TEST"], name, { type: "image/jpeg" });
const { condition: _condition, notes: _notes, ...blankReading } = BLANK_FACTS;
const reading: CardReading = {
  ...blankReading,
  player: "Sam Testman",
  sport: "Hockey",
  year: "2025",
  manufacturer: "Topps",
  set_name: "Chrome",
  card_number: "88",
  variation: "Refractor",
  print_run: "20/25",
  is_rookie: true,
  unsure: ["variation"],
};
const pictures = { front: picture("front.jpg"), back: null };

describe("a card on the add-inventory forms", () => {
  it("needs a title, player, sport and price, and nothing else", () => {
    expect(entryProblems(newEntry())).toEqual(["title", "player", "sport", "price"]);
    const typed = changeTitle(newEntry(), "2025 Topps Chrome - Sam Testman #88");
    expect(typed.facts.player).toBe("Sam Testman");
    expect(entryProblems({ ...typed, sport: "Hockey", price: "5" })).toEqual([]);
  });

  it("needs no player for a group, and refuses a bad count or listed price", () => {
    const group = { ...newEntry(), title: "2024 Topps base", sport: "Baseball", price: "20", count: "40" };
    expect(entryProblems(group)).toEqual([]);
    expect(entryProblems({ ...group, title: "Sam", count: "x", listedPrice: "ten" })).toHaveLength(3);
  });

  it("won't save a grade on a card that isn't graded, and keeps each card's own answers (#483)", () => {
    const ready = { ...newEntry(), title: "TEST", sport: "Hockey", price: "5" };
    const player = changeFact(ready, "player", "Sam Testman");
    const plain = changeFact(changeFact(player, "graded_answer", "No"), "numbered_answer", "No");
    const graded = changeFact(changeFact(player, "graded_answer", "Yes"), "grade", "10");
    expect([entryProblems(plain), entryProblems(graded)]).toEqual([[], []]);
    expect(entryProblems(changeFact(plain, "grade", "10"))).toEqual(['"Grade" cleared, or another answer']);
    expect(purchaseCard(plain).details).toMatchObject({ graded_answer: "No", numbered_answer: "No", grade: "" });
    expect(purchaseCard(graded).details).toMatchObject({ graded_answer: "Yes", numbered_answer: "", grade: "10" });
  });

  it("asks about a team when its sport changes, until it is kept, cleared or replaced (#484)", () => {
    const ready = { ...newEntry(), title: "TEST", sport: "Baseball", price: "5" };
    const card = changeFact(changeFact(ready, "player", "Sam Testman"), "team", "Detroit Tigers");
    const moved = changeSport(card, "Basketball");
    const asked = ["team checked for the new sport"];
    expect([entryProblems(card), entryProblems(moved)]).toEqual([[], asked]);
    expect(moved.facts.team).toBe("Detroit Tigers");
    for (const settled of [keepTeam(moved), changeFact(moved, "team", ""), changeFact(moved, "team", "TEST Owls")]) {
      expect(entryProblems(settled)).toEqual([]);
    }
    const batch = { ...emptyBatch(), shared: { sport: "Baseball", assignedTo: "", location: "" } };
    const rows = [card, changeFact(card, "team", ""), { ...card, sport: "Hockey" }];
    const shared = shareWithRows({ ...batch, rows }, "sport", "Basketball");
    expect(shared.rows.map((row) => [row.sport, row.teamToCheck])).toEqual([
      ["Basketball", true],
      ["Basketball", false],
      ["Hockey", false],
    ]);
  });

  it("sends every answer, with a blank listed price as none", () => {
    const entry = { ...newEntry(), title: "TEST", location: "Binder 2", listedDate: "2026-12-05" };
    expect(purchaseCard(changeFact(entry, "year", "2025")).details).toMatchObject({
      location: "Binder 2",
      listed_price_cents: null,
      listed_date: "2026-12-05",
      year: "2025",
    });
  });
});

describe("filling a card in from its scan", () => {
  it("fills the blanks, writes the title, and marks what to check until it is changed", () => {
    const read = applyReading(startReading(newEntry(), pictures), pictures, reading);
    expect(purchaseCard(read).description).toBe("2025 Topps Chrome - Sam Testman #88 Refractor 20/25 (RC)");
    expect(entryProblems(read)).toEqual(["price"]);
    expect(read.unsure).toEqual(["variation"]);
    expect(changeFact(read, "variation", "Gold").unsure).toEqual([]);
  });

  it("keeps what a person typed, and replaces what an earlier scan said", () => {
    const typed = changeFact(startReading(newEntry(), pictures), "variation", "Gold");
    const first = applyReading(typed, pictures, reading);
    const second = applyReading(first, pictures, { ...reading, player: "Pat Example", is_rookie: false });
    expect(second.facts).toMatchObject({ variation: "Gold", player: "Pat Example", is_rookie: false });
    expect(second.unsure).toEqual([]);
  });

  it("keeps the picture and fills in nothing when no card reader is connected", () => {
    const kept = applyReading(startReading(newEntry(), pictures), pictures, null);
    expect([kept.scan, kept.front, kept.facts]).toEqual(["kept", pictures.front, BLANK_FACTS]);
  });

  it("puts picked photos in the order they were taken", () => {
    const names = inPictureOrder([picture("IMG_10.HEIC"), picture("IMG_9.HEIC")]).map((file) => file.name);
    expect(names).toEqual(["IMG_9.HEIC", "IMG_10.HEIC"]);
  });

  it("ignores a late answer about a picture that was replaced", () => {
    const rescanned = startReading(newEntry(), { front: picture("again.jpg"), back: null });
    expect(applyReading(rescanned, pictures, reading)).toBe(rescanned);
  });

  it("puts scans on the untouched card first, then on new ones", () => {
    const entries = [{ ...newEntry(), title: "typed by hand" }, newEntry()];
    const scans = pairSides([picture("1"), picture("2"), picture("3")], true);
    const shared = { sport: "Hockey", assignedTo: "eBay", location: "" };
    const { entries: next, placed } = placeScans(entries, scans, shared);
    expect(next.map((entry) => entry.front?.name)).toEqual([undefined, "1", "3"]);
    expect(next.map((entry) => entry.back?.name)).toEqual([undefined, "2", undefined]);
    expect(placed.map(({ id }) => id)).toEqual([next[1].id, next[2].id]);
    expect(next[2].assignedTo).toBe("eBay");
  });
});

it("writes the maker once when the set's name has it too", () => {
  expect(titleFromFacts({ ...BLANK_FACTS, manufacturer: "Topps", set_name: "Topps Chrome", player: "Sam" })).toBe(
    "Topps Chrome - Sam",
  );
});
