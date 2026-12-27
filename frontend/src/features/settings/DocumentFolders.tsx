// Settings › My business: the folders for company papers in Operations › Documents (#494). Only someone who may change
// the business settings sees it. Each button saves at once.

import { useState, type FormEvent } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { addFolder, changeFolder, loadFolders, type Folder } from "./businessApi";

// As long as backend/cardlot/services/document_folders.py takes.
const NAME_LENGTH = 40;

type Save = (change: () => Promise<unknown>, said: string) => Promise<void>;

export function DocumentFolders({ say }: { say: (text: string) => void }) {
  const folders = useLoad(loadFolders);
  const saving = useAction();
  const [added, setAdded] = useState("");
  const problem = saving.error || folders.error;
  const save: Save = (change, said) =>
    saving.run(async () => {
      await change();
      say(said);
    }, folders.reload);
  const add = (event: FormEvent) => {
    event.preventDefault();
    void save(async () => {
      await addFolder(added);
      setAdded("");
    }, "Folder added.");
  };

  return (
    <section className="card set-card">
      <b>Folders for company papers</b>
      <div className="set-about">A hidden folder takes no new papers. It still shows while it holds any.</div>
      {folders.data?.map((folder) => (
        <FolderRow key={folder.name} folder={folder} busy={saving.busy} save={save} />
      ))}
      <form onSubmit={add} style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
        <input
          aria-label="A new folder"
          placeholder="A new folder"
          required
          maxLength={NAME_LENGTH}
          value={added}
          onChange={(e) => setAdded(e.target.value)}
        />
        <button className="btn2" disabled={saving.busy}>
          Add the folder
        </button>
      </form>
      {problem ? (
        <div role="alert" className="set-error">
          {problem}
        </div>
      ) : null}
    </section>
  );
}

function FolderRow({ folder, busy, save }: { folder: Folder; busy: boolean; save: Save }) {
  const [name, setName] = useState(folder.name);
  if (folder.fixed) {
    return (
      <div className="set-row">
        <span>{folder.name} (your accountant opens it, so it stays)</span>
      </div>
    );
  }
  const rename = (event: FormEvent) => {
    event.preventDefault();
    void save(() => changeFolder(folder.name, { new_name: name }), "Folder renamed. Its papers moved with it.");
  };
  return (
    <form className="set-row" onSubmit={rename}>
      <input
        aria-label={`Name of the folder ${folder.name}`}
        required
        maxLength={NAME_LENGTH}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button className="btn2" disabled={busy || name === folder.name}>
        Rename
      </button>
      <button
        type="button"
        className="btn2"
        disabled={busy}
        aria-label={`${folder.hidden ? "Show" : "Hide"} the folder ${folder.name}`}
        onClick={() =>
          void save(
            () => changeFolder(folder.name, { hidden: !folder.hidden }),
            folder.hidden ? "Folder shown." : "Folder hidden.",
          )
        }
      >
        {folder.hidden ? "Show" : "Hide"}
      </button>
    </form>
  );
}
