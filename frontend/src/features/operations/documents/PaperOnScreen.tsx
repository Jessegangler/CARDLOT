// "Show": the paper over the whole screen, to hold up at a booth.

import { useEffect, useRef, useState } from "react";
import { BlobPicture } from "../../../lib/BlobPicture";
import { useEscape } from "../../../lib/useEscape";
import { isPdf, printPaper } from "./showPaper";

export function PaperOnScreen({ name, paper, close }: { name: string; paper: Blob; close: () => void }) {
  const [problem, setProblem] = useState("");
  const whole = useRef<HTMLDivElement>(null);
  useEscape(true, close);
  useEffect(() => {
    // A browser that refuses still shows it over the whole window.
    whole.current?.requestFullscreen?.().catch(() => undefined);
    return () => {
      if (document.fullscreenElement) void document.exitFullscreen();
    };
  }, []);
  const print = () =>
    printPaper(paper).catch((error: unknown) =>
      setProblem(error instanceof Error ? error.message : "It didn't print."),
    );

  return (
    <div className="papers-screen" role="dialog" aria-modal="true" aria-label={name} ref={whole}>
      <div className="papers-screen-bar">
        <b>{name}</b>
        <button className="btn2" onClick={() => void print()}>
          Print
        </button>
        <button className="btn2" autoFocus onClick={close}>
          Close
        </button>
      </div>
      {problem ? (
        <div className="papers-error" role="alert">
          {problem}
        </div>
      ) : null}
      {isPdf(paper) ? <PdfFrame paper={paper} name={name} /> : <BlobPicture blob={paper} name={name} />}
    </div>
  );
}

function PdfFrame({ paper, name }: { paper: Blob; name: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(paper);
    if (frame.current) frame.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [paper]);
  return <iframe ref={frame} title={name} />;
}
