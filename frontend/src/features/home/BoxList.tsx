// The boxes of Home as a list: a tick for each, and moving them by dragging or with the buttons (#439). Used for your own
// Home (ChangeHome.tsx) and for a role's (settings/HomeByRole.tsx).

import { useState } from "react";
import type { Permission } from "../../lib/whoIsIn";
import { FIGURES, figuresFor } from "./homeFigures";
import {
  moveUnit,
  PICTURES,
  placesFor,
  switchBox,
  switchFigure,
  topBoxes,
  type BoxId,
  type HomeLayout,
  type LayoutKind,
} from "./homeBoxes";
import "./home.css";

interface BoxListProps {
  layout: HomeLayout;
  kind: LayoutKind;
  may: (permission: Permission) => boolean;
  change: (layout: HomeLayout) => void;
}

export function BoxList({ layout, kind, may, change }: BoxListProps) {
  const [dragged, setDragged] = useState("");
  const move = (id: string, to: string) => change(moveUnit(layout, kind, id, to));
  const tick = (box: { id: BoxId; name: string }) => (
    <label key={box.id}>
      <input
        type="checkbox"
        checked={!layout.hidden.includes(box.id)}
        onChange={() => change(switchBox(layout, box.id))}
      />
      {box.name}
    </label>
  );
  return (
    <div className="box-list">
      <section aria-label="At the top">
        <h3 className="lbl">At the top</h3>
        <div className="box-row">
          <div className="box-ticks">{topBoxes(may).map(tick)}</div>
        </div>
      </section>
      {placesFor(layout, kind, may).map(({ name, units }) => (
        <section key={name} aria-label={name}>
          <h3 className="lbl">{name}</h3>
          {units.map((unit, at) => {
            const title = unit.boxes.map((box) => box.name).join(", ");
            return (
              <div
                key={unit.id}
                className={dragged === unit.id ? "box-row box-row-dragged" : "box-row"}
                draggable={units.length > 1}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  setDragged(unit.id);
                }}
                onDragEnd={() => setDragged("")}
                onDragOver={(event) => {
                  if (units.some((each) => each.id === dragged)) event.preventDefault();
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  move(dragged, unit.id);
                }}
              >
                <div className="box-ticks">{unit.boxes.map(tick)}</div>
                {units.length > 1 ? (
                  <>
                    <button
                      type="button"
                      className="btn2"
                      aria-label={`Move up: ${title}`}
                      disabled={at === 0}
                      onClick={() => move(unit.id, units[at - 1].id)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn2"
                      aria-label={`Move down: ${title}`}
                      disabled={at === units.length - 1}
                      onClick={() => move(unit.id, units[at + 1].id)}
                    >
                      ↓
                    </button>
                  </>
                ) : null}
              </div>
            );
          })}
        </section>
      ))}
      <section aria-label="More figures at the top">
        <h3 className="lbl">More figures at the top</h3>
        <div className="box-row">
          <div className="box-ticks box-figures">
            {figuresFor(may).map((id) => (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={layout.figures.includes(id)}
                  onChange={() => change(switchFigure(layout, id))}
                />
                {FIGURES[id].name}
              </label>
            ))}
          </div>
        </div>
      </section>
      <section aria-label="In the room that is left">
        <h3 className="lbl">In the room that is left</h3>
        <div className="box-row">
          <div className="box-ticks">{tick(PICTURES)}</div>
        </div>
      </section>
    </div>
  );
}
