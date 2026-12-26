// For who works at several businesses on one server (#443): pick the one to open. Whoever runs the server can add one.

import { useState, type FormEvent } from "react";
import { useAction, useLoad } from "../features/bookkeeping/useLoad";
import { getJson, postJson } from "../lib/apiClient";

interface Business {
  number: number;
  name: string;
}

interface Businesses {
  businesses: Business[];
  may_make: boolean;
  /** For CARDLOT support: the businesses whose owner lets them look now. */
  to_help?: Business[];
}

interface NewBusiness {
  business: Business;
  /** For its owner to get in, when CARDLOT couldn't email it. */
  link: string | null;
}

interface Props {
  opened: () => void;
  logOut: () => void;
}

const warning = { color: "#d7263d", fontSize: "14px" };
const column = { display: "flex", flexDirection: "column", gap: "14px" } as const;

export function PickBusiness({ opened, logOut }: Props) {
  const mine = useLoad(() => getJson<Businesses>("/api/businesses"));
  const opening = useAction();
  const [adding, setAdding] = useState(false);
  const enter = (number: number) => () => {
    void opening.run(() => postJson("/api/businesses/enter", { number }), opened);
  };
  const error = opening.error || mine.error;

  const button = ({ number, name }: Business, className: string) => (
    <button key={number} className={className} type="button" disabled={opening.busy} onClick={enter(number)}>
      {name}
    </button>
  );

  return (
    <>
      {mine.data?.businesses.map((each) => button(each, "btn"))}
      {mine.data?.to_help?.length ? (
        <>
          <div style={{ fontSize: "14px" }}>These let you look now, as support:</div>
          {mine.data.to_help.map((each) => button(each, "btn2"))}
        </>
      ) : null}
      {mine.data?.businesses.length === 0 && !mine.data.to_help?.length ? (
        <div style={{ fontSize: "14px" }}>You don&apos;t work at a business here. Ask its owner to invite you.</div>
      ) : null}
      {error ? (
        <div role="alert" style={warning}>
          {error}
        </div>
      ) : null}
      {adding ? <AddBusiness done={mine.reload} /> : null}
      {mine.data?.may_make && !adding ? (
        <button className="btn2" type="button" onClick={() => setAdding(true)}>
          Add a business
        </button>
      ) : null}
      <button className="btn2" type="button" onClick={logOut}>
        Log out
      </button>
    </>
  );
}

const FIELDS = [
  { key: "name", label: "Name of the business", type: "text" },
  { key: "owner_name", label: "The owner's name", type: "text" },
  { key: "owner_email", label: "The owner's email address", type: "email" },
  { key: "owner_username", label: "A username for the owner", type: "text" },
] as const;
const EMPTY = { name: "", owner_name: "", owner_email: "", owner_username: "" };

function AddBusiness({ done }: { done: () => void }) {
  const [typed, setTyped] = useState(EMPTY);
  const [made, setMade] = useState<NewBusiness | null>(null);
  const making = useAction();
  const isComplete = FIELDS.every(({ key }) => typed[key].trim());

  const make = (event: FormEvent) => {
    event.preventDefault();
    void making.run(async () => {
      setMade(await postJson<NewBusiness>("/api/businesses", typed));
      setTyped(EMPTY);
    }, done);
  };

  return (
    <form onSubmit={make} style={column}>
      {FIELDS.map(({ key, label, type }) => (
        <label key={key}>
          <span className="lbl">{label}</span>
          <input
            className="in"
            type={type}
            autoCapitalize={key === "owner_username" ? "none" : undefined}
            value={typed[key]}
            onChange={(e) => setTyped({ ...typed, [key]: e.target.value })}
          />
        </label>
      ))}
      {making.error ? (
        <div role="alert" style={warning}>
          {making.error}
        </div>
      ) : null}
      {made ? (
        <div role="status" style={{ fontSize: "14px", overflowWrap: "anywhere" }}>
          {made.business.name} is ready. {howToGetIn(made)}
        </div>
      ) : null}
      <button className="btn2" type="submit" disabled={making.busy || !isComplete}>
        {making.busy ? "Making it…" : "Make this business"}
      </button>
    </form>
  );
}

function howToGetIn({ link }: NewBusiness): string {
  if (!link) return "Its owner got an email with a link to get in.";
  return `Send its owner this link to get in. It works once, for 7 days, and only for them: ${link}`;
}
