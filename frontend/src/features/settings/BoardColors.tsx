// Settings › Account: the color of your board on Home (#439). Who may change people picks it for the others too.

import { useState } from "react";
import { boardColors, changeColor, homeTeam } from "../../lib/team";
import { can } from "../../lib/whoIsIn";
import { useAction } from "../bookkeeping/useLoad";

export function BoardColors({ me, say }: { me: string; say: (text: string) => void }) {
  const save = useAction();
  const [, redraw] = useState(0);
  const members = homeTeam().filter((member) => can("team") && (member.id === me || can("people")));
  if (!members.length) return null;
  const pick = (id: string, color: string) =>
    save.run(async () => {
      await changeColor(id, color);
      redraw((count) => count + 1);
      say("Color saved.");
    });
  return (
    <section className="card set-card">
      <b>Colors on Home</b>
      {members.map((member) => (
        <div key={member.id} className="set-row">
          <div>{member.name}</div>
          <div className="set-colors" role="group" aria-label={`${member.name}'s color`}>
            {boardColors().map((color, index) => (
              <button
                key={color}
                className="set-color"
                style={{ background: color }}
                aria-label={`Color ${index + 1}`}
                aria-pressed={member.color === color}
                disabled={save.busy}
                onClick={() => pick(member.id, color)}
              />
            ))}
          </div>
        </div>
      ))}
      {save.error ? (
        <div role="alert" className="set-error">
          {save.error}
        </div>
      ) : null}
    </section>
  );
}
