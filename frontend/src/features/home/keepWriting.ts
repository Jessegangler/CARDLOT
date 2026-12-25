import type { MouseEvent } from "react";

/** Keeps the cursor in the note's text, and the phone's keyboard up, while a button on the same note is pressed. */
export const keepWriting = (event: MouseEvent) => event.preventDefault();
