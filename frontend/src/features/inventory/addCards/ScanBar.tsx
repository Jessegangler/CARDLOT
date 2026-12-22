// "Scan card" on the add-inventory forms: take pictures, choose them, or drop them here. Or connect the folder a card
// scanner saves to, and every card put through it lands on the form by itself.

import { useRef, useState, type DragEvent } from "react";
import "./addCards.css";
import { PICTURE_TYPES, inPictureOrder, pairSides, type CardPictures } from "./cardEntryLogic";
import { useScannerFolder } from "./scannerFolder";

export function ScanBar({ onScans }: { onScans: (cards: CardPictures[]) => void }) {
  const [twoSided, setTwoSided] = useState(true);
  const [over, setOver] = useState(false);
  const [front, setFront] = useState<File | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const addPictures = (files: File[]) => {
    if (files.length) onScans(pairSides(inPictureOrder(files), twoSided));
  };
  const hover = (event: DragEvent) => {
    event.preventDefault(); // without this the browser opens the picture instead
    setOver(true);
  };

  const fromScanner = (files: File[]) => {
    const sides = front ? [front, ...files] : files;
    const lastIsAlone = twoSided && sides.length % 2 === 1;
    setFront(lastIsAlone ? sides[sides.length - 1] : null);
    const cards = pairSides(lastIsAlone ? sides.slice(0, -1) : sides, twoSided);
    if (cards.length) onScans(cards);
  };
  const scanner = useScannerFolder(fromScanner);

  const addFrontAlone = () => {
    if (front) onScans([{ front, back: null }]);
    setFront(null);
  };
  const changeSides = (both: boolean) => {
    setTwoSided(both);
    if (!both) addFrontAlone();
  };

  return (
    <div
      className={over ? "scan-bar over" : "scan-bar"}
      onDragEnter={hover}
      onDragOver={hover}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        addPictures([...event.dataTransfer.files]);
      }}
    >
      <button className="btn" onClick={() => picker.current?.click()}>
        📷 Scan card / add photos
      </button>
      <input
        ref={picker}
        type="file"
        accept={PICTURE_TYPES}
        multiple
        hidden
        aria-label="Card pictures"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = ""; // so the same picture can be chosen again
          addPictures(files);
        }}
      />
      {scanner.available ? (
        <button className="btn2" onClick={scanner.connected ? scanner.stop : scanner.connect}>
          {scanner.connected ? "Stop the scanner" : "Connect card scanner"}
        </button>
      ) : null}
      <label className="purchase-check">
        <input type="checkbox" checked={twoSided} onChange={(event) => changeSides(event.target.checked)} />
        <span>Front and back of each card</span>
      </label>
      <div className="scan-bar-note" role="status">
        {scanner.connected ? (
          front ? (
            <>
              Got the front. Now the back.{" "}
              <button className="btn2" onClick={addFrontAlone}>
                No back
              </button>
            </>
          ) : (
            `Scanner on, watching "${scanner.name}". Put a card through.`
          )
        ) : (
          "Take photos with your phone, or drop them here. Pick many at once: front, back, front, back."
        )}
      </div>
      {scanner.error ? (
        <div role="alert" className="purchase-error">
          {scanner.error}
        </div>
      ) : null}
    </div>
  );
}
