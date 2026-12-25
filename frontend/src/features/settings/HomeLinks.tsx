// Settings › My business: the shortcuts on Home (#494). Only someone who may change the business settings sees it.

import { useState, type FormEvent } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadHomeLinks, saveHomeLinks, type HomeLink } from "./businessApi";

// As many as backend/cardlot/services/business_choices.py takes, and its longest name, address and line.
const MOST_LINKS = 6;
const BOXES: [keyof HomeLink, string, number][] = [
  ["title", "Name", 30],
  ["url", "Address (https://…)", 300],
  ["note", "Small line under it", 40],
];

export function HomeLinks({ say }: { say: (text: string) => void }) {
  const saved = useLoad(loadHomeLinks);
  const saving = useAction();
  /** The list as it is being changed, or null while it is as saved. */
  const [changed, setChanged] = useState<HomeLink[] | null>(null);
  const links = changed ?? saved.data ?? [];
  const problem = saving.error || saved.error;

  const change = (index: number, part: Partial<HomeLink>) =>
    setChanged(links.map((link, at) => (at === index ? { ...link, ...part } : link)));
  const save = (event: FormEvent) => {
    event.preventDefault();
    void saving.run(async () => {
      await saveHomeLinks(links);
      setChanged(null);
      say("Shortcuts saved.");
    }, saved.reload);
  };

  return (
    <form className="card set-card" onSubmit={save}>
      <b>Shortcuts on Home</b>
      {links.map((link, index) => (
        <div key={index} className="set-row">
          {BOXES.map(([key, label, longest]) => (
            <input
              key={key}
              aria-label={`${label} of shortcut ${index + 1}`}
              placeholder={label}
              value={link[key]}
              maxLength={longest}
              required={key !== "note"}
              onChange={(e) => change(index, { [key]: e.target.value })}
            />
          ))}
          <button
            type="button"
            className="btn2"
            aria-label={`Remove shortcut ${index + 1}`}
            onClick={() => setChanged(links.filter((_, at) => at !== index))}
          >
            Remove
          </button>
        </div>
      ))}
      {saved.data ? (
        <div style={{ display: "flex", gap: "8px" }}>
          <button
            type="button"
            className="btn2"
            disabled={links.length >= MOST_LINKS}
            onClick={() => setChanged([...links, { title: "", url: "", note: "" }])}
          >
            Add a shortcut
          </button>
          <button className="btn" disabled={!changed || saving.busy}>
            Save shortcuts
          </button>
        </div>
      ) : null}
      {problem ? (
        <div role="alert" className="set-error">
          {problem}
        </div>
      ) : null}
    </form>
  );
}
