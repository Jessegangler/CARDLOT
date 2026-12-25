// The last step of "Bring in a spreadsheet": what came in.

import { formatCents } from "../purchase/purchaseLogic";
import { DownloadProblems } from "./ProblemRows";
import { ImportName } from "./ImportName";
import type { ProblemRow, SheetImport } from "./spreadsheetApi";
import { count } from "./spreadsheetLogic";
import { UndoImport } from "./UndoImport";

interface ResultStepProps {
  made: SheetImport;
  problems: ProblemRow[];
  onUndone: (row: SheetImport) => void;
  onRenamed: (name: string) => void;
  onAnother: () => void;
  onSeeCards: () => void;
}

export function ResultStep({ made, problems, onUndone, onRenamed, onAnother, onSeeCards }: ResultStepProps) {
  return (
    <div className="sheet-result">
      <p className="big" role="status">
        {count(made.cards, "card is", "cards are")} in
      </p>
      <p>
        From {made.file_name}, for {formatCents(made.cost_cents)} in total
        {made.sold_cards ? `. ${count(made.sold_cards, "of them was", "of them were")} already sold` : ""}.
      </p>
      {made.pile_cards ? (
        <p>{count(made.pile_cards, "of them is", "of them are")} in piles, under Inventory › Low-value cards.</p>
      ) : null}
      <ImportName row={made} onRenamed={onRenamed} />
      {made.rows_left_out ? (
        <p>
          {count(made.rows_left_out, "row was", "rows were")} left out.{" "}
          {problems.length ? <DownloadProblems problems={problems} /> : null}
        </p>
      ) : null}
      {made.rows_already_in ? (
        <p>
          {count(made.rows_already_in, "row was", "rows were")} left out because the card is in already, or may be.
          Those cards stayed as they were.
        </p>
      ) : null}
      <div className="purchase-actions">
        <UndoImport row={made} onUndone={() => onUndone(made)} />
        <button className="btn2" onClick={onAnother}>
          Bring in another
        </button>
        <button className="btn" onClick={onSeeCards}>
          See your cards
        </button>
      </div>
    </div>
  );
}
