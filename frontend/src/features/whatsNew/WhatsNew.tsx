import { Overlay } from "../../lib/Overlay";
import { useEscape } from "../../lib/useEscape";
import { NEWS } from "./news";
import "./whatsNew.css";

// At noon, so that no time zone makes it the day before.
const inWords = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

export function WhatsNew({ onClose }: { onClose: () => void }) {
  useEscape(true, onClose);
  return (
    <Overlay label="What's new" onClickBeside={onClose}>
      <div className="card whatsNew">
        <div className="whatsNew-top">
          <h2 className="h2">What's new</h2>
          <button className="btn2" onClick={onClose}>
            Close
          </button>
        </div>
        {NEWS.map(({ day, lines }) => (
          <section key={day}>
            <h3>{inWords(day)}</h3>
            <ul>
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Overlay>
  );
}
