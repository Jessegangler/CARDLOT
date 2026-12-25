// Settings › Backups, "Delete a person's data" (#446): find a name everywhere, tick which places are this person, and
// replace it. The amounts, dates and entries stay. docs/DELETE_A_PERSON.md says exactly what goes.

import { useState } from "react";
import { useAction } from "../bookkeeping/useLoad";
import { deletePerson, findPerson, type PersonFound } from "./deletePersonApi";

const placesInWords = (count: number) => `${count} ${count === 1 ? "place" : "places"}`;

export function DeletePerson() {
  const [name, setName] = useState("");
  const [found, setFound] = useState<PersonFound | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState("");
  const action = useAction();

  const show = (result: PersonFound) => {
    setFound(result);
    setTicked(new Set(result.places.filter((place) => place.sure).map((place) => place.key)));
    setAsking(false);
  };
  const find = () =>
    action.run(async () => {
      setDone("");
      show(await findPerson(name));
    });
  const remove = () =>
    action.run(async () => {
      const result = await deletePerson(name, [...ticked]);
      show(result.left);
      setTicked(new Set()); // what is left was left on purpose
      setDone(`Deleted in ${placesInWords(result.changed)}. No amount changed.`);
    });
  const typeName = (typed: string) => {
    setName(typed);
    setFound(null); // the list was for the name before
    setAsking(false);
    setDone("");
    action.clearError();
  };
  const tick = (key: string) => {
    const next = new Set(ticked);
    if (!next.delete(key)) next.add(key);
    setTicked(next);
    setAsking(false);
  };

  const places = found?.places ?? [];
  return (
    <section className="card set-card set-everything">
      <div>
        <b>Delete a person&apos;s data</b>
        <div className="set-about">
          For a buyer or anyone else who asks for it. Their name becomes &quot;deleted customer&quot; in contacts,
          booked entries, bank lines and History. The amounts, dates and entries stay, so your books and taxes
          don&apos;t change.
        </div>
      </div>
      <form
        className="set-place-typed"
        onSubmit={(event) => {
          event.preventDefault();
          find();
        }}
      >
        <label className="set-place-typed">
          <span className="lbl">Their full name</span>
          <input className="in" value={name} maxLength={160} onChange={(event) => typeName(event.target.value)} />
        </label>
        <button className="btn2" disabled={action.busy || !name.trim()}>
          {action.busy && !found ? "Looking…" : "Find it"}
        </button>
        <div className="set-about">
          Also look for other spellings, their email address and their handle, one by one.
        </div>
      </form>
      {done ? (
        <div className="set-saved" role="status">
          {done}
        </div>
      ) : null}
      {found && !places.length && !done ? (
        <div className="set-about" role="status">
          This name isn&apos;t in CARDLOT.
        </div>
      ) : null}
      {places.length ? (
        <>
          <div>
            {done ? "Still in" : "Found in"} {placesInWords(places.length)}. Tick the ones that are this person.
            {places.some((place) => !place.sure) ? " A card has this name too, so look at each one." : ""}
          </div>
          <div className="set-person-places">
            {places.map((place) => (
              <label key={place.key} className="set-person-place">
                <input type="checkbox" checked={ticked.has(place.key)} onChange={() => tick(place.key)} />
                <span>
                  <b>{place.where}</b> {place.text}
                </span>
              </label>
            ))}
          </div>
          {asking ? (
            <div>
              <div className="set-warning">This can&apos;t be undone. Delete the name in these places?</div>
              <div className="set-row-buttons">
                <button className="btn" disabled={action.busy} onClick={remove}>
                  {action.busy ? "Deleting…" : "Yes, delete it"}
                </button>
                <button className="btn2" disabled={action.busy} onClick={() => setAsking(false)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button className="btn" disabled={!ticked.size} onClick={() => setAsking(true)}>
              Delete in {placesInWords(ticked.size)}
            </button>
          )}
        </>
      ) : null}
      {found?.rename_by_hand.length ? (
        <div className="set-warning">
          These lots or piles have the name too: {found.rename_by_hand.join(", ")}. Rename them in Inventory first, then
          find the person again, because the old name stays in History until you do.
        </div>
      ) : null}
      {found ? (
        <div className="set-about">
          CARDLOT can&apos;t read photos and PDFs, so look through receipts and documents yourself. Older backups keep
          the name until they are cleared out, for up to 12 months. After restoring one, do this again.
        </div>
      ) : null}
      {action.error ? (
        <div className="set-warning" role="alert">
          {action.error}
        </div>
      ) : null}
    </section>
  );
}
