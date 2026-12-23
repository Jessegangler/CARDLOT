// Showing and printing a paper inside CARDLOT (#234). The server only sends documents as downloads. Here a PDF or a
// picture, and nothing else, becomes a file in this tab under a type from this list, so no upload can run as a page.

import { fetchBlob } from "../../../lib/apiClient";
import type { DocumentVersion } from "./documentsApi";

const PDF = "application/pdf";
/** HEIC is left out: most browsers can't draw it. */
const SHOWN_TYPES = [PDF, "image/jpeg", "image/png", "image/gif", "image/webp"];
/** The last paper printed. It has to stay while its print window is open, so it goes when the next one is printed. */
let printed: { frame: HTMLIFrameElement; url: string } | null = null;

export function canShow(paper: DocumentVersion): boolean {
  return SHOWN_TYPES.includes(paper.content_type);
}

export function isPdf(paper: Blob): boolean {
  return paper.type === PDF;
}

/** The file, ready to show. Phones often can't show a PDF inside a page, so that is said instead of an empty box. */
export async function openPaper(paper: DocumentVersion): Promise<Blob> {
  if (!canShow(paper)) throw new Error("Only PDFs and pictures open here. Download it instead.");
  if (paper.content_type === PDF && navigator.pdfViewerEnabled === false) {
    throw new Error("This browser can't show PDFs inside CARDLOT. Download it and open it from there.");
  }
  return new Blob([await fetchBlob(paper.url)], { type: paper.content_type });
}

/** Opens the print window with only the paper, from a hidden frame. */
export async function printPaper(paper: Blob): Promise<void> {
  if (printed) {
    printed.frame.remove();
    URL.revokeObjectURL(printed.url);
  }
  const url = URL.createObjectURL(paper);
  const frame = document.createElement("iframe");
  printed = { frame, url };
  frame.title = "The paper to print";
  frame.className = "papers-print-frame";
  if (isPdf(paper)) {
    const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
    frame.src = url;
    document.body.append(frame);
    await loaded;
  } else {
    document.body.append(frame);
    const picture = frame.contentDocument!.createElement("img");
    picture.style.maxWidth = "100%";
    picture.src = url;
    frame.contentDocument!.body.append(picture);
    await picture.decode();
  }
  try {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
  } catch {
    // Firefox keeps its PDF viewer closed to the page around it.
    throw new Error("This browser can't print it from here. Press Show, and use the print button on the PDF.");
  }
}
