// The boxes on Home, which of them someone sees and in what order (#439). A layout is what a person or the owner chose;
// it only hides and sorts. What a role may see comes first: a box it may not have is never offered (lib/whoIsIn.ts), and
// neither is one of something the business doesn't use (lib/features.ts).
//
// The two boxes at the top, Current listings and Total sales, can be hidden but not moved. Other figures can be added
// under them (homeFigures.ts).

import { uses } from "../../lib/features";
import type { Permission } from "../../lib/whoIsIn";
import type { FigureId } from "./homeFigures";
import type { ScreenSize } from "../../lib/useScreenSize";

/** Saved on the server, so a name never gets another meaning. */
export type BoxId =
  | "listings"
  | "total_sales"
  | "calendar"
  | "next"
  | "shortcuts"
  | "sabo"
  | "todos"
  | "notes"
  | "keeping_up"
  | "week"
  | "news"
  | "sales"
  | "pictures";

export interface HomeLayout {
  hidden: string[];
  /** Units from top to bottom, on a computer, and on a phone or tablet. Empty is the way CARDLOT starts. */
  desktop: string[];
  compact: string[];
  /** Added at the top, under the two boxes (homeFigures.ts). */
  figures: string[];
}

export type LayoutKind = "desktop" | "compact";

export const STANDARD_LAYOUT: HomeLayout = { hidden: [], desktop: [], compact: [], figures: [] };

export const kindOf = (size: ScreenSize): LayoutKind => (size === "desktop" ? "desktop" : "compact");

const BOXES: Record<BoxId, { name: string; needs?: Permission; isTodos?: boolean }> = {
  listings: { name: "Current listings" },
  total_sales: { name: "Total sales", needs: "see_cost" },
  calendar: { name: "Rolling calendar", needs: "see_team" },
  next: { name: "Up next", needs: "see_team" },
  shortcuts: { name: "Shortcuts" },
  sabo: { name: "Sabo" },
  todos: { name: "To-dos", needs: "see_team", isTodos: true },
  notes: { name: "Sticky notes", needs: "see_team", isTodos: true },
  keeping_up: { name: "Who's keeping up", needs: "see_team", isTodos: true },
  week: { name: "This week", needs: "see_books" },
  news: { name: "Highlights and headlines" },
  sales: { name: "Recent sales", needs: "see_cost" },
  pictures: { name: "Pictures at the sides" },
};

/** What moves as one, by the name its place is saved under. */
interface Unit {
  id: string;
  boxes: BoxId[];
}

interface Place {
  name: string;
  units: Unit[];
}

const alone = (...boxes: BoxId[]): Unit[] => boxes.map((box) => ({ id: box, boxes: [box] }));

/** Where each unit is, in the order CARDLOT starts with. A unit moves within its place, because a side is too narrow for
 * a board. The pictures fill what room is left, so they have no place of their own. */
const PLACES: Record<LayoutKind, Place[]> = {
  desktop: [
    { name: "Left side", units: alone("calendar", "next", "shortcuts") },
    { name: "In the middle", units: [...alone("sabo"), { id: "boards", boxes: ["todos", "notes"] }] },
    { name: "Beside the boards", units: alone("keeping_up", "week") },
    { name: "Right side", units: alone("news", "sales") },
  ],
  compact: [
    {
      name: "Above the figures",
      units: [...alone("next"), { id: "boards", boxes: ["todos", "notes", "keeping_up"] }, ...alone("week")],
    },
    {
      name: "Under the figures",
      units: [{ id: "calendar", boxes: ["calendar", "shortcuts"] }, ...alone("sales", "news", "sabo")],
    },
  ],
};

/** The boxes in a unit that someone with these permissions can have. */
function offered(boxes: BoxId[], may: (permission: Permission) => boolean): BoxId[] {
  return boxes.filter((box) => {
    const { needs, isTodos } = BOXES[box];
    return (!needs || may(needs)) && (!isTodos || uses("todos"));
  });
}

/** The saved order, with a unit that isn't in it (it came with a newer CARDLOT) after the one it normally follows. */
function inOrder(units: Unit[], saved: string[]): Unit[] {
  const sorted = units
    .filter((unit) => saved.includes(unit.id))
    .sort((one, other) => saved.indexOf(one.id) - saved.indexOf(other.id));
  units.forEach((unit, at) => {
    if (sorted.includes(unit)) return;
    sorted.splice(at ? sorted.indexOf(units[at - 1]) + 1 : 0, 0, unit);
  });
  return sorted;
}

/** The places as someone can set them up: their units in order, with only the boxes they can have. */
export function placesFor(
  layout: HomeLayout,
  kind: LayoutKind,
  may: (permission: Permission) => boolean,
): { name: string; units: { id: string; boxes: { id: BoxId; name: string }[] }[] }[] {
  return PLACES[kind]
    .map((place) => ({
      name: place.name,
      units: inOrder(place.units, layout[kind])
        .map((unit) => ({
          id: unit.id,
          boxes: offered(unit.boxes, may).map((box) => ({ id: box, name: BOXES[box].name })),
        }))
        .filter((unit) => unit.boxes.length),
    }))
    .filter((place) => place.units.length);
}

/** The boxes at the top that someone with these permissions can have. */
export const topBoxes = (may: (permission: Permission) => boolean) =>
  offered(["listings", "total_sales"], may).map((box) => ({ id: box, name: BOXES[box].name }));

export const PICTURES = { id: "pictures", name: BOXES.pictures.name } as const;

/** What Home draws: per place the units with a box left in them, and whether a box is on. */
export function shownBoxes(layout: HomeLayout, kind: LayoutKind, may: (permission: Permission) => boolean) {
  const shows = (box: BoxId) => !layout.hidden.includes(box) && offered([box], may).length > 0;
  const places = PLACES[kind].map((place) =>
    inOrder(place.units, layout[kind])
      .filter((unit) => unit.boxes.some(shows))
      .map((unit) => unit.id),
  );
  return { shows, places };
}

const switched = (list: string[], id: string) =>
  list.includes(id) ? list.filter((each) => each !== id) : [...list, id];

export const switchBox = (layout: HomeLayout, box: BoxId): HomeLayout => ({
  ...layout,
  hidden: switched(layout.hidden, box),
});

export const switchFigure = (layout: HomeLayout, figure: FigureId): HomeLayout => ({
  ...layout,
  figures: switched(layout.figures, figure),
});

/** Puts a unit where another one of its place is now. */
export function moveUnit(layout: HomeLayout, kind: LayoutKind, id: string, to: string): HomeLayout {
  const place = PLACES[kind].find(({ units }) => units.some((unit) => unit.id === id));
  if (id === to || !place?.units.some((unit) => unit.id === to)) return layout;
  const order = PLACES[kind].flatMap(({ units }) => inOrder(units, layout[kind]).map((unit) => unit.id));
  const at = order.indexOf(to);
  const others = order.filter((each) => each !== id);
  others.splice(at, 0, id);
  return { ...layout, [kind]: others };
}
