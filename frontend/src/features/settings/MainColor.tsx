// Settings › My business: the main color, for everyone who works here (#494). Only someone who may change the business
// settings sees it. A click saves it.

import { useAction } from "../bookkeeping/useLoad";
import { MAIN_COLORS } from "../../lib/mainColor";
import { saveMainColor } from "./businessApi";

interface MainColorProps {
  saved: string | undefined;
  say: (text: string) => void;
  reload: () => void;
}

export function MainColor({ saved = "red", say, reload }: MainColorProps) {
  const saving = useAction();
  const pick = (color: string) =>
    saving.run(async () => {
      await saveMainColor(color);
      say("Color saved. The others see it when they open CARDLOT again.");
    }, reload);

  return (
    <section className="card set-card">
      <b>Main color (buttons and the lines that show where you are)</b>
      <div className="set-colors" role="group" aria-label="Main color">
        {Object.entries(MAIN_COLORS).map(([name, color]) => (
          <button
            key={name}
            className="set-color"
            style={{ background: color }}
            aria-label={name}
            aria-pressed={name === saved}
            disabled={saving.busy}
            onClick={() => void pick(name)}
          />
        ))}
      </div>
      {saving.error ? (
        <div role="alert" className="set-error">
          {saving.error}
        </div>
      ) : null}
    </section>
  );
}
