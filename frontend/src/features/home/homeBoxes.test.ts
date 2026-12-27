import { afterEach, describe, expect, it } from "vitest";
import { setFeaturesOff } from "../../lib/features";
import type { Permission } from "../../lib/whoIsIn";
import { moveUnit, placesFor, shownBoxes, STANDARD_LAYOUT, switchBox } from "./homeBoxes";

const everything = () => true;
const seller = (permission: Permission) => ["see_team", "team", "sell"].includes(permission);

describe("The boxes on Home", () => {
  afterEach(() => setFeaturesOff([]));

  it("never offers or shows a box the role may not see, whatever is saved", () => {
    const layout = { ...STANDARD_LAYOUT, desktop: ["sales", "news", "week"] };
    const offered = placesFor(layout, "desktop", seller).flatMap(({ units }) => units.map((unit) => unit.id));
    expect(offered).not.toContain("sales");
    expect(offered).not.toContain("week");
    expect(shownBoxes(layout, "desktop", seller).places[3]).toEqual(["news"]);
  });

  it("keeps the order in which boxes were put, and gives a box from a newer version its usual place", () => {
    const moved = moveUnit(STANDARD_LAYOUT, "compact", "sabo", "calendar");
    expect(shownBoxes(moved, "compact", everything).places[1]).toEqual(["sabo", "calendar", "sales", "news"]);
    expect(moved.desktop).toEqual([]); // a computer has its own order
    const back = moveUnit(moved, "compact", "sabo", "news");
    expect(shownBoxes(back, "compact", everything).places).toEqual(
      shownBoxes(STANDARD_LAYOUT, "compact", everything).places,
    );
    const older = { ...STANDARD_LAYOUT, desktop: ["shortcuts", "calendar"] };
    expect(shownBoxes(older, "desktop", everything).places[0]).toEqual(["shortcuts", "calendar", "next"]);
  });

  it("takes the boards away only when to-dos and notes are both off", () => {
    const noNotes = switchBox(STANDARD_LAYOUT, "notes");
    expect(shownBoxes(noNotes, "desktop", everything).places[1]).toContain("boards");
    expect(shownBoxes(switchBox(noNotes, "todos"), "desktop", everything).places[1]).toEqual(["sabo"]);
    expect(switchBox(noNotes, "notes")).toEqual(STANDARD_LAYOUT);
    setFeaturesOff(["todos"]);
    expect(shownBoxes(STANDARD_LAYOUT, "desktop", everything).places[2]).toEqual(["week"]);
  });
});
