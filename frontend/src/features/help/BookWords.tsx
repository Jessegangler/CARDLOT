import { BOOK_WORDS, type BookWord } from "./words";
import "./help.css";

/** Explains the bookkeeping words of a screen right there, closed until someone wants it. */
export function BookWords({ words }: { words: BookWord[] }) {
  return (
    <details className="book-words">
      <summary>In plain words: {words.join(", ")}</summary>
      {words.map((word) => (
        <p key={word}>{BOOK_WORDS[word]}</p>
      ))}
    </details>
  );
}
