// The bar for changing many cards at once (#147). Fill in only what should change, check the summary, then save.
// All the cards change or none; the server names any card it refuses. Undo is offered right after saving.

import { useId, useState, type FormEvent } from "react";
import { useLoad } from "../../bookkeeping/useLoad";
import {
  BULK_TEXTS,
  EMPTY_FORM,
  changesFrom,
  conflicts,
  describe,
  named,
  preview,
  refused,
  writtenOver,
  type BulkChanges,
  type BulkForm,
  type Conflict,
} from "./bulkEditLogic";
import { offeredSports, placesToAssign } from "./cardEditLogic";
import { cardLink } from "./cardLink";
import { FLAG_FIELDS, NOT_APPLICABLE, notApplicable } from "./cardFacts";
import { LiveOnEbayWarning } from "./LiveOnEbayWarning";
import { TeamBox } from "./TeamBox";
import { loadTeams, wrongSport } from "./teams";
import { bulkEdit, type BulkResult, type CardRow, type FilterChoices } from "./cardsApi";

/** How many cards the check shows old and new values for. */
const PREVIEWED = 4;

interface BulkEditBarProps {
  cards: CardRow[];
  /** What cards have now, offered while typing so a name is spelled the same everywhere. */
  choices: FilterChoices | null;
  close: () => void;
  saved: (result: BulkResult, summary: string) => void;
  /** The server said no: a card may have changed since, so load the cards again. */
  refresh: () => void;
}

export function BulkEditBar({ cards, choices, close, saved, refresh }: BulkEditBarProps) {
  const [form, setForm] = useState<BulkForm>(EMPTY_FORM);
  const [checking, setChecking] = useState<BulkChanges | null>(null);
  /** What the new answers rule out: offered to clear, and then cleared with the save (#483). */
  const [canClear, setCanClear] = useState(false);
  const [clearing, setClearing] = useState<Conflict[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const update = (changed: Partial<BulkForm>) => {
    setForm({ ...form, ...changed });
    setChecking(null);
    setCanClear(false);
    setProblem(null);
  };
  const set = (field: Exclude<keyof BulkForm, "texts" | "flags">) => (value: string) => update({ [field]: value });
  const replacing = checking ? writtenOver(cards, checking) : [];
  const teams = useLoad(loadTeams);
  // The sport the Team box lists: the one being set, or the one every picked card has already (#484).
  const sports = new Set(cards.map((card) => card.sport));
  const teamSport = form.sport || (sports.size === 1 ? [...sports][0] : "");
  const clearedTeams = clearing.filter(({ held }) => "team" in held).length;
  const count = `${cards.length} card${cards.length === 1 ? "" : "s"}`;

  /** The first Enter: read the form and show what will change, or why it can't. */
  const check = (clear = false) => {
    setCanClear(false);
    const made = changesFrom(form);
    if ("problem" in made) {
      setProblem(made.problem);
      return;
    }
    const wontChange = refused(cards, made.changes);
    if (wontChange.length) {
      const named = wontChange
        .slice(0, 5)
        .map((card) => card.serial)
        .join(", ");
      const more = wontChange.length > 5 ? ` and ${wontChange.length - 5} more` : "";
      setProblem(`These can't change, so nothing will: ${named}${more}. Unselect them first.`);
      return;
    }
    const { team } = made.changes;
    if (team && !teamSport) {
      setProblem("Pick one sport for these cards before you change their team, or clear the team.");
      return;
    }
    if (team && wrongSport(teams.data, teamSport, team)) {
      setProblem(`${team} isn't a ${teamSport} team. Pick another or clear it.`);
      return;
    }
    const contradicting = conflicts(cards, made.changes, teams.data);
    const clearSettlesIt = contradicting.every((conflict) => conflict.canClear);
    if (contradicting.length && !(clear && clearSettlesIt)) {
      const what = `The answers and the details don't fit together on ${named(contradicting)}.`;
      setProblem(`${what} ${clearSettlesIt ? "Clear those details, or unselect them." : "Unselect them first."}`);
      setCanClear(clearSettlesIt);
      return;
    }
    setProblem(null);
    setClearing(contradicting);
    setChecking(made.changes);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!checking) {
      check();
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const result = await bulkEdit(
        cards.map((card) => card.id),
        checking,
        clearing,
      );
      saved(result, describe(checking));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Nothing was changed.");
      setChecking(null);
      refresh();
    } finally {
      setBusy(false);
    }
  };

  const listedHere = cards.some((card) => card.status === "listed");
  return (
    <form
      className="card bulk-bar"
      aria-label="Change the selected cards"
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          if (checking) setChecking(null);
          else close();
        }
      }}
    >
      <div className="bulk-bar-head">
        <b>Change {count}</b>
        <span className="bulk-bar-hint">
          Only what you fill in changes. Enter checks, Enter again saves, Esc cancels.
        </span>
      </div>
      <div className="bulk-fields">
        <label className="bulk-price">
          <span className="lbl">Asking price</span>
          <span className="bulk-price-row">
            <select
              className="in"
              aria-label="Set the price or move it"
              value={form.priceMode}
              onChange={(e) => set("priceMode")(e.target.value)}
            >
              <option value="set">Set to $</option>
              <option value="percent">Move by %</option>
            </select>
            <input
              className="in"
              autoFocus
              inputMode="decimal"
              placeholder={form.priceMode === "set" ? "0.00" : "Minus to lower"}
              value={form.price}
              onChange={(e) => set("price")(e.target.value)}
            />
          </span>
        </label>
        <Field label="Listed date" type="date" value={form.listedDate} change={set("listedDate")} />
        <Field label="Location" value={form.location} change={set("location")} suggestions={choices?.locations} />
        <Field
          label="Assigned to"
          value={form.assignedTo}
          change={set("assignedTo")}
          suggestions={[...new Set([...placesToAssign().filter(Boolean), ...(choices?.assigned_to ?? [])])]}
        />
        <Field label="Lot" value={form.lot} change={set("lot")} suggestions={choices?.lots} />
        <label>
          <span className="lbl">Status</span>
          <select className="in" value={form.status} onChange={(e) => set("status")(e.target.value)}>
            <option value="">Leave it</option>
            <option value="hold">Hold</option>
            <option value="listed">Listed</option>
          </select>
        </label>
      </div>
      <div className="lbl">What is on the card</div>
      <div className="bulk-fields">
        <Pick
          label="Sport"
          value={form.sport}
          change={set("sport")}
          options={offeredSports()
            .filter(({ name }) => name)
            .map(({ name }) => [name, name])}
        />
        {BULK_TEXTS.map(({ name, label, suggest, choices: options }) => {
          const value = form.texts[name] ?? "";
          // Ruled out for every picked card, by the answer being set or the one each card has (#483).
          const answer = form.texts.graded_answer;
          const ruledOut = cards.every((card) =>
            notApplicable({ ...card, ...(answer ? { graded_answer: answer } : {}), [name]: value }, name),
          );
          if (ruledOut) {
            return (
              <span key={name}>
                <span className="lbl">{label}</span>
                <span className="not-applicable">{NOT_APPLICABLE}</span>
              </span>
            );
          }
          const change = (text: string) => update({ texts: { ...form.texts, [name]: text } });
          if (name === "team") {
            return (
              <label key={name}>
                <span className="lbl">{label}</span>
                <TeamBox
                  sport={teamSport}
                  value={value}
                  maxLength={60}
                  ariaLabel={label}
                  review={Boolean(form.sport)}
                  noSport={sports.size > 1 ? "Pick one sport above, or cards of one sport." : undefined}
                  onChange={change}
                />
              </label>
            );
          }
          return options ? (
            <Pick
              key={name}
              label={label}
              value={value}
              change={change}
              options={options.filter(Boolean).map((option) => [option, option])}
            />
          ) : (
            <Field key={name} label={label} value={value} change={change} suggestions={suggest && choices?.[suggest]} />
          );
        })}
        {FLAG_FIELDS.map(({ name, label }) => (
          <Pick
            key={name}
            label={label}
            value={form.flags[name] ?? ""}
            change={(flag) => update({ flags: { ...form.flags, [name]: flag as "" | "yes" | "no" } })}
            options={[
              ["yes", "Yes"],
              ["no", "No"],
            ]}
          />
        ))}
      </div>
      <div className="bulk-note">
        Sold, At grader and Lost go through their own screens, which book them. Cost and purchase date never change
        here.
        {listedHere ? " Changing the status or price here doesn't change anything on eBay." : ""}
      </div>
      {form.status === "hold" ? <LiveOnEbayWarning cardIds={cards.map((card) => card.id)} /> : null}
      {checking ? (
        <div className="bulk-check" role="status">
          <b>
            Change {count}: {describe(checking)}
          </b>
          <ul>
            {cards.slice(0, PREVIEWED).map((card) => (
              <li key={card.id} {...cardLink({ id: card.id, title: card.description, sport: card.sport })}>
                <span className="card-table-serial">{card.serial}</span> {preview(card, checking).join("; ")}
              </li>
            ))}
            {replacing.length ? <li>Replaces the {replacing.join(", ")}</li> : null}
            {clearing.length ? <li>Clears {named(clearing)}</li> : null}
            {clearedTeams ? (
              <li>
                Clears the team on {clearedTeams} card{clearedTeams === 1 ? "" : "s"}
              </li>
            ) : null}
            {cards.length > PREVIEWED ? <li>and {cards.length - PREVIEWED} more</li> : null}
          </ul>
        </div>
      ) : null}
      {problem ? (
        <div role="alert" className="purchase-error">
          {problem}{" "}
          {canClear ? (
            <button className="btn2" type="button" onClick={() => check(true)}>
              Clear them when I save
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="bulk-actions">
        <button className="btn" type="submit" disabled={busy}>
          {busy ? "Saving…" : checking ? `Save ${count}` : "Check"}
        </button>
        <button className="btn2" type="button" onClick={checking ? () => setChecking(null) : close}>
          {checking ? "Back" : "Cancel"}
        </button>
      </div>
    </form>
  );
}

interface FieldProps {
  label: string;
  value: string;
  change: (value: string) => void;
  type?: string;
  suggestions?: string[];
}

function Field({ label, value, change, type = "text", suggestions }: FieldProps) {
  const listId = useId();
  return (
    <label>
      <span className="lbl">{label}</span>
      <input
        className="in"
        type={type}
        list={suggestions ? listId : undefined}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
      {suggestions ? (
        <datalist id={listId}>
          {suggestions.filter(Boolean).map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
      ) : null}
    </label>
  );
}

interface PickProps {
  label: string;
  value: string;
  change: (value: string) => void;
  /** Each value and its words. */
  options: [string, string][];
}

function Pick({ label, value, change, options }: PickProps) {
  return (
    <label>
      <span className="lbl">{label}</span>
      <select className="in" value={value} onChange={(e) => change(e.target.value)}>
        <option value="">Leave it</option>
        {options.map(([option, words]) => (
          <option key={option} value={option}>
            {words}
          </option>
        ))}
      </select>
    </label>
  );
}
