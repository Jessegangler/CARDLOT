// Rows with many cards, such as "Dollar box, 400 cards" (#481): a group of the same card, or a pile kept by count.

import { uses } from "../../../lib/features";
import { formatCents } from "../purchase/purchaseLogic";
import type { Becomes, Box, Preview } from "./spreadsheetApi";
import { answerBox, count, type Choices } from "./spreadsheetLogic";

interface BoxesProps {
  preview: Preview;
  choices: Choices;
  onChange: (choices: Choices) => void;
}

export function Boxes({ preview, choices, onChange }: BoxesProps) {
  const all = preview.boxes ?? [];
  // With low-value cards turned off, only a row that may be a pile we have still needs an answer.
  const boxes = uses("low_value") ? all : all.filter((box) => box.cards_in_pile);
  const more = preview.more_boxes ?? 0;
  if (!boxes.length) return null;
  return (
    <section>
      <h3 className="lbl">Rows with many cards</h3>
      <p>
        <strong>Are these the same card many times, or a box of cheap cards?</strong> A box comes in as a low-value
        pile: you sell from it by count.
      </p>
      <p className="sheet-note">
        A pile keeps its name, count, cost and asking price per card. Other columns of that row are not kept. A box that
        belongs to someone else: leave it out here, and take it in under Inventory › Consignment.
      </p>
      <ul className="sheet-list">
        {boxes.map((box) => (
          <li key={`${box.sheet} ${box.row}`}>
            <span>
              Row {box.row}: <strong>{box.name}</strong>
              <span className="sheet-note">{boxFacts(box)}</span>
            </span>
            <BoxAnswer box={box} onChange={(becomes) => onChange(answerBox(choices, box, becomes))} />
          </li>
        ))}
      </ul>
      {more ? (
        <p className="sheet-note">And {count(more, "smaller row")}, which come in as the same card many times.</p>
      ) : null}
    </section>
  );
}

function boxFacts(box: Box): string {
  return [
    `${count(box.cards, "card")} for ${formatCents(box.cost_cents)}`,
    box.asking_price_cents ? `asking ${formatCents(box.asking_price_cents)} each` : "",
    box.cards_in_pile === null ? "" : `you have a pile with this name, with ${count(box.cards_in_pile, "card")}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function BoxAnswer({ box, onChange }: { box: Box; onChange: (becomes: Becomes) => void }) {
  const name = `Row ${box.row}, ${box.name}`;
  const answers: { becomes: Becomes; label: string }[] = [
    { becomes: "cards", label: "The same card" },
    { becomes: "pile", label: box.cards_in_pile === null ? "A pile" : "Add to that pile" },
    { becomes: "out", label: box.cards_in_pile ? "Already in" : "Leave out" },
  ];
  return (
    <span className="sheet-in-or-not" role="radiogroup" aria-label={name}>
      {answers.map(({ becomes, label }) => (
        <label key={becomes} className="btn2 sheet-day">
          <input
            type="radio"
            name={`${box.sheet} ${name}`}
            checked={box.becomes === becomes}
            onChange={() => onChange(becomes)}
          />
          {label}
        </label>
      ))}
    </span>
  );
}
