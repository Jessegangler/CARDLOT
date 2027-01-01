// The first five minutes of a new business (#441): four short pages, and then you're in. Every page is saved as you go
// on, and one you left opens again, on another computer too.

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { openAgain } from "../../app/session";
import { ErrorNote } from "../bookkeeping/ui";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadBusiness, saveBusiness, type Business } from "../settings/businessApi";
import { STRUCTURES, ZONES, zoneOf } from "../settings/businessChoices";
import { allOwners } from "../../lib/owners";
import { MoreOwners, OwnerRows } from "../settings/OwnerRows";
import { editOwner, loadOwners, loadShares, saveShares, type OwnerShares } from "../settings/ownersApi";
import { readRows, rowsFrom, type ShareRow } from "../settings/ownersLogic";
import { STATES } from "../settings/states";
import {
  forgetDrafts,
  goToPage,
  loadFirstStart,
  saveCameFrom,
  saveUses,
  useDraft,
  type FirstStart as Saved,
} from "./firstStartApi";
import { LookAround } from "./LookAround";
import "./firstStart.css";

const PAGES = 4;

export interface Me {
  id: number;
  name: string;
}

interface Loaded {
  saved: Saved;
  business: Business;
  shares: OwnerShares;
}

export function FirstStart({ me, logOut }: { me: Me; logOut: (() => void) | null }) {
  const loaded = useLoad(async (): Promise<Loaded> => {
    const [saved, business, shares] = await Promise.all([loadFirstStart(), loadBusiness(), loadShares(), loadOwners()]);
    return { saved, business, shares };
  });
  return (
    <main className="first-start">
      <LookAround />
      {loaded.data ? <Pages key="pages" {...loaded.data} me={me} /> : null}
      {loaded.error ? (
        <section className="card first-page">
          <ErrorNote text={loaded.error} />
          <button className="btn" onClick={loaded.reload}>
            Try again
          </button>
        </section>
      ) : loaded.data ? null : (
        <p role="status">Loading…</p>
      )}
      {logOut ? (
        <button className="linkish" onClick={logOut}>
          Log out
        </button>
      ) : null}
    </main>
  );
}

function Pages({ saved, business, shares, me }: Loaded & { me: Me }) {
  const [page, setPage] = useState(saved.page);
  const moving = useAction();
  /** Saves the page they are on, then opens the other. The last one leads into CARDLOT. */
  const go = (to: number, save: () => Promise<unknown> = () => Promise.resolve()) =>
    void moving.run(async () => {
      await save();
      await goToPage(to);
      if (to <= PAGES) return setPage(to);
      forgetDrafts();
      openAgain();
    });
  const shared = { go, busy: moving.busy, error: moving.error };
  if (page === 1) return <YourBusiness {...shared} business={business} />;
  if (page === 2) return <WhoOwnsIt {...shared} shares={shares} me={me} />;
  if (page === 3) return <WhatYouDo {...shared} used={saved.used} business={business} />;
  return <HowYouKeepTrack {...shared} cameFrom={saved.came_from} />;
}

interface PageProps {
  go: (to: number, save?: () => Promise<unknown>) => void;
  busy: boolean;
  error: string;
}

interface FrameProps extends PageProps {
  page: number;
  title: string;
  about: string;
  save: () => Promise<unknown>;
  /** What still has to be filled in. */
  missing?: string;
  canSkip?: boolean;
  children: ReactNode;
}

function Frame({ page, title, about, save, missing, canSkip, children, go, busy, error }: FrameProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [asked, setAsked] = useState(false);
  // The keyboard and a screen reader go along to each new page.
  useEffect(() => heading.current?.focus(), []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setAsked(true);
    if (!missing) go(page + 1, save);
  };
  return (
    <form className="card first-page" onSubmit={submit} aria-label={title}>
      <span className="first-count">
        Page {page} of {PAGES}
      </span>
      <progress className="first-progress" max={PAGES} value={page} aria-hidden="true" />
      <h1 className="h2" ref={heading} tabIndex={-1}>
        {title}
      </h1>
      <p className="set-about">{about}</p>
      {children}
      {asked && missing ? (
        <p role="alert" className="set-error">
          {missing}
        </p>
      ) : null}
      <ErrorNote text={error} />
      <div className="first-buttons">
        {page > 1 ? (
          <button type="button" className="btn2" disabled={busy} onClick={() => go(page - 1)}>
            Back
          </button>
        ) : null}
        {canSkip ? (
          <button type="button" className="btn2" disabled={busy} onClick={() => go(page + 1)}>
            Skip
          </button>
        ) : null}
        <button className="btn" disabled={busy}>
          {page === PAGES ? "Open CARDLOT" : "Next"}
        </button>
      </div>
      <p className="set-about">You can change this later under Settings › My business.</p>
    </form>
  );
}

function YourBusiness({ business, ...rest }: PageProps & { business: Business }) {
  const [typed, setTyped] = useDraft("business", () => ({
    name: business.legal_name || business.display_name,
    state: business.state ?? "",
    zone: business.time_zone ?? "",
    structure: business.legal_structure ?? "",
  }));
  const missing = !typed.name.trim()
    ? "Type the name of your business."
    : !typed.state
      ? "Pick your state."
      : !typed.structure
        ? "Pick what your business is. “I'm not sure” is fine too."
        : "";
  const save = async () => {
    // Asked again, because this may be a second visit: nothing saved meanwhile is put back.
    const now = await loadBusiness();
    await saveBusiness({
      ...now,
      legal_name: typed.name.trim(),
      display_name: now.display_name || typed.name.trim(),
      state: typed.state,
      time_zone: typed.zone || zoneOf(typed.state),
      legal_structure: typed.structure,
    });
  };
  return (
    <Frame
      {...rest}
      page={1}
      title="Your business"
      about="Four short pages, and you're in. Only the first two have to be filled in."
      save={save}
      missing={missing}
    >
      <label>
        <b>What is your business called?</b>
        <span className="set-about">Printed on your invoices and reports. No business name? Type your own.</span>
        <input
          className="in"
          value={typed.name}
          maxLength={120}
          autoComplete="organization"
          onChange={(event) => setTyped({ ...typed, name: event.target.value })}
        />
      </label>
      <label>
        <b>Which state is it in?</b>
        <span className="set-about">For sales tax, and for your clock.</span>
        <select
          className="in"
          value={typed.state}
          onChange={(event) => setTyped({ ...typed, state: event.target.value, zone: zoneOf(event.target.value) })}
        >
          <option value="">Pick one</option>
          {STATES.map((state) => (
            <option key={state}>{state}</option>
          ))}
        </select>
      </label>
      {typed.state ? (
        <label>
          <b>Your time zone</b>
          <span className="set-about">Decides what day it is for due dates and reminders.</span>
          <select
            className="in"
            value={typed.zone || zoneOf(typed.state)}
            onChange={(event) => setTyped({ ...typed, zone: event.target.value })}
          >
            {ZONES.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label>
        <b>What is your business?</b>
        <span className="set-about">Printed in the package for your accountant.</span>
        <select
          className="in"
          value={typed.structure}
          onChange={(event) => setTyped({ ...typed, structure: event.target.value })}
        >
          <option value="">Pick one</option>
          {STRUCTURES.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </Frame>
  );
}

/** Who is signed in while sign-in is off: nobody's name. */
const NOBODY = "CARDLOT";

const nameOf = (id: number) => allOwners().find((owner) => owner.id === id)?.name ?? "";

function WhoOwnsIt({ shares, me, ...rest }: PageProps & { shares: OwnerShares; me: Me }) {
  const { whole, changes } = shares;
  const [rows, setRows] = useDraft<ShareRow[]>("owners", () => {
    const [first, ...others] = rowsFrom(changes.at(-1), whole, nameOf);
    return [{ ...first, name: first.name || (me.name === NOBODY ? "" : me.name) }, ...others];
  });
  const { shares: typed, problem } = readRows(rows, whole);
  const save = async () => {
    await saveShares(changes.at(-1)?.from_day ?? null, typed);
    // Their own row knows who they are, so Performance can show them their own share.
    const mine = (await loadOwners()).find((owner) => owner.name === me.name && owner.user_id === null);
    const isTaken = allOwners().some((owner) => owner.user_id === me.id);
    if (mine && !isTaken) await editOwner(mine.id, mine.name, me.id);
  };
  return (
    <Frame
      {...rest}
      page={2}
      title="Who owns it"
      about="Just you? Then this is filled in already. The profit is split by these percentages."
      save={save}
      missing={problem}
    >
      <div className="first-owners">
        <OwnerRows rows={rows} change={setRows} />
        <div className="first-buttons">
          <MoreOwners rows={rows} whole={whole} change={setRows} />
        </div>
      </div>
      <p className="set-about">
        An owner doesn&apos;t need a login, and someone who only works for you isn&apos;t an owner. CARDLOT never needs
        a Social Security number.
      </p>
    </Frame>
  );
}

const SELLS: [string, string][] = [
  ["ebay", "eBay"],
  ["whatnot", "Whatnot"],
  ["in_person", "Card shows"],
  ["direct", "Direct sales, such as in DMs"],
  ["consignment", "Consignment: cards of or with someone else"],
  ["grading", "Sending cards to be graded"],
  ["youtube", "A YouTube channel"],
  ["workers", "I have people working for me"],
];

function WhatYouDo({ used, business, ...rest }: PageProps & { used: string[]; business: Business }) {
  const [ticked, setTicked] = useDraft("uses", () => ({
    used,
    sports: !business.sports?.hidden.length,
    other: Boolean(business.sports?.added.length),
    kinds: business.sports?.added.join(", ") ?? "",
  }));
  const kinds = ticked.other
    ? ticked.kinds
        .split(",")
        .map((kind) => kind.trim())
        .filter(Boolean)
    : [];
  const missing =
    ticked.other && !kinds.length
      ? "Type which other cards you sell, such as Pokémon."
      : !ticked.sports && !ticked.other
        ? "Tick the kind of cards you sell."
        : "";
  const flip = (key: string) =>
    setTicked({
      ...ticked,
      used: ticked.used.includes(key) ? ticked.used.filter((each) => each !== key) : [...ticked.used, key],
    });
  return (
    <Frame
      {...rest}
      page={3}
      title="What do you do?"
      about="What you don't tick is hidden, so there is less to look at. Nothing is lost by a wrong tick."
      save={() => saveUses({ used: ticked.used, sells_sports: ticked.sports, other_cards: kinds })}
      missing={missing}
      canSkip
    >
      <fieldset className="first-ticks">
        <legend>Tick what fits</legend>
        {SELLS.map(([key, label]) => (
          <Tick key={key} label={label} on={ticked.used.includes(key)} flip={() => flip(key)} />
        ))}
      </fieldset>
      <fieldset className="first-ticks">
        <legend>Which cards?</legend>
        <Tick label="Sports cards" on={ticked.sports} flip={() => setTicked({ ...ticked, sports: !ticked.sports })} />
        <Tick label="Other cards" on={ticked.other} flip={() => setTicked({ ...ticked, other: !ticked.other })} />
      </fieldset>
      {ticked.other ? (
        <label>
          <b>Which other cards?</b>
          <span className="set-about">Put a comma between them.</span>
          <input
            className="in"
            value={ticked.kinds}
            maxLength={200}
            placeholder="Pokémon, Magic"
            onChange={(event) => setTicked({ ...ticked, kinds: event.target.value })}
          />
        </label>
      ) : null}
    </Frame>
  );
}

function Tick({ label, on, flip }: { label: string; on: boolean; flip: () => void }) {
  return (
    <label className={on ? "first-tick first-tick-on" : "first-tick"}>
      <input type="checkbox" checked={on} onChange={flip} />
      {label}
    </label>
  );
}

const WAYS: [string, string][] = [
  ["spreadsheet", "A spreadsheet"],
  ["another_app", "Another app"],
  ["xero", "Xero"],
  ["quickbooks", "QuickBooks"],
  ["nothing", "Nothing yet"],
];

function HowYouKeepTrack({ cameFrom, ...rest }: PageProps & { cameFrom: string }) {
  const [way, setWay] = useDraft("came-from", () => cameFrom);
  return (
    <Frame
      {...rest}
      page={4}
      title="How do you keep track today?"
      about="So the next steps fit what you have. Nothing is brought in yet."
      save={() => saveCameFrom(way)}
      missing={way ? "" : "Pick one, or choose Skip."}
      canSkip
    >
      <fieldset className="first-ticks">
        <legend>Your cards and your books</legend>
        {WAYS.map(([key, label]) => (
          <label key={key} className={way === key ? "first-tick first-tick-on" : "first-tick"}>
            <input type="radio" name="came-from" checked={way === key} onChange={() => setWay(key)} />
            {label}
          </label>
        ))}
      </fieldset>
    </Frame>
  );
}
