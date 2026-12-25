// "Here's how I read your cards. Is this right?": the columns, the first cards, what needs a look, and the totals.

import { STATUS_LABELS } from "../cards/cardTableLogic";
import { formatCents } from "../purchase/purchaseLogic";
import { AlreadyIn } from "./AlreadyIn";
import { Boxes } from "./Boxes";
import { ProblemRows } from "./ProblemRows";
import { SheetColumns } from "./SheetColumns";
import type { DraftCard, Preview } from "./spreadsheetApi";
import { cardFacts, cardMoney, count, readyWords, toggleSheet, type Choices } from "./spreadsheetLogic";

const CARDS_SHOWN = 6;

interface CheckStepProps {
  preview: Preview;
  choices: Choices;
  isReading: boolean;
  isSaving: boolean;
  error: string;
  onChange: (choices: Choices) => void;
  onSave: () => void;
  onStartAgain: () => void;
}

export function CheckStep(props: CheckStepProps) {
  const { preview, choices, isReading, isSaving, error, onChange, onSave, onStartAgain } = props;
  const { sheets, totals, again } = preview;
  const warnings = [...preview.warnings, ...sheets.flatMap((sheet) => sheet.warnings)];
  const read = sheets.filter((sheet) => sheet.is_read);
  return (
    <fieldset className="sheet-check" disabled={isSaving}>
      <p className="sheet-question">Here&apos;s how I read your cards. Is this right?</p>
      <p className="sheet-file">
        <span className="sheet-note">{preview.file_name}. Nothing is saved yet.</span>
        <button className="btn2" onClick={onStartAgain}>
          Choose another file
        </button>
      </p>

      {sheets.length > 1 ? (
        <section>
          <h3 className="lbl">Which sheets to read</h3>
          <ul className="sheet-picks">
            {sheets.map((sheet) => (
              <li key={sheet.name}>
                <label className="purchase-check">
                  <input
                    type="checkbox"
                    checked={choices.sheets ? choices.sheets.includes(sheet.name) : sheet.is_read}
                    disabled={sheet.is_read && read.length === 1}
                    onChange={() => onChange(toggleSheet(choices, sheets, sheet.name))}
                  />
                  <span>
                    <strong>{sheet.name}</strong>{" "}
                    <span className="sheet-note">
                      {sheet.is_read ? `${sheet.cards.toLocaleString("en-US")} cards` : sheet.reason}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {choices.dayFirst !== null || sheets.some((sheet) => sheet.asks_day_first) ? (
        <section>
          <h3 className="lbl">In your sheet, what day is 3/4/2026?</h3>
          <div className="trade-choices">
            {[
              { name: "March 4", dayFirst: false },
              { name: "April 3", dayFirst: true },
            ].map(({ name, dayFirst }) => (
              <label key={name} className="btn2 sheet-day">
                <input
                  type="radio"
                  name="sheet-day"
                  checked={(choices.dayFirst ?? false) === dayFirst}
                  onChange={() => onChange({ ...choices, dayFirst })}
                />
                {name}
              </label>
            ))}
          </div>
        </section>
      ) : null}

      {read.map((sheet) => (
        <SheetColumns
          key={sheet.name}
          sheet={sheet}
          title={read.length > 1 ? `Your columns on "${sheet.name}"` : "Your columns"}
          fields={preview.fields}
          choices={choices}
          onChange={onChange}
        />
      ))}

      {preview.already_in ? null : <AlreadyIn again={again} choices={choices} onChange={onChange} />}

      {preview.already_in ? null : <Boxes preview={preview} choices={choices} onChange={onChange} />}

      {preview.cards.length ? (
        <section>
          <h3 className="lbl">Your first {again.left_out.cards ? "new " : ""}cards, as they will look</h3>
          <ul className="sheet-list">
            {preview.cards.slice(0, CARDS_SHOWN).map((card) => (
              <CardAsItWillLook key={`${card.sheet} ${card.row}`} card={card} />
            ))}
          </ul>
        </section>
      ) : null}

      {warnings.length ? (
        <section>
          <h3 className="lbl">Good to know</h3>
          <ul className="sheet-warnings">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <ProblemRows preview={preview} choices={choices} onChange={onChange} />

      <div className="sheet-totals" aria-busy={isReading}>
        <h3 className="lbl">
          {isReading ? "Reading it again…" : `${readyWords(totals)}. Compare with your own sheet`}
        </h3>
        <dl className={isReading ? "old" : ""}>
          <Total name="Cards" value={totals.cards.toLocaleString("en-US")} />
          <Total name="Total cost" value={formatCents(totals.cost_cents)} />
          <Total name="Sold" value={totals.sold.toLocaleString("en-US")} />
          {totals.purchase_fees_cents ? (
            <Total name="Shipping and fees, on top" value={formatCents(totals.purchase_fees_cents)} />
          ) : null}
        </dl>
        {again.left_out.cards ? (
          <p className="sheet-note">
            Your whole sheet: {count(again.in_file.cards, "card")} for {formatCents(again.in_file.cost_cents)}. Left
            out, because they are in or may be: {again.left_out.cards.toLocaleString("en-US")} for{" "}
            {formatCents(again.left_out.cost_cents)}.
          </p>
        ) : null}
        {error || preview.already_in ? (
          <div role="alert" className="purchase-error">
            {error || preview.already_in}
          </div>
        ) : null}
        <div className="purchase-actions">
          <button className="btn" disabled={isReading || !totals.cards || preview.already_in !== ""} onClick={onSave}>
            {isSaving ? "Bringing in your cards…" : "Yep, that looks right"}
          </button>
        </div>
      </div>
    </fieldset>
  );
}

function Total({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd className="big">{value}</dd>
    </div>
  );
}

function CardAsItWillLook({ card }: { card: DraftCard }) {
  const { description, group_count, status, cost_cents } = card.details;
  return (
    <li>
      <span>
        <strong>{description}</strong> {group_count > 1 ? <span className="chip">{group_count} cards</span> : null}
        <span className="sheet-note">{cardFacts(card).join(" · ")}</span>
      </span>
      <span className="sheet-card-money">
        <span className={`chip card-status card-status-${status}`}>{STATUS_LABELS[status]}</span>{" "}
        <strong>{formatCents(cost_cents)}</strong>
        <span className="sheet-note">{cardMoney(card).join(" · ")}</span>
      </span>
    </li>
  );
}
