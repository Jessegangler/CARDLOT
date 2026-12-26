// Shows the little Markdown the papers are written in: ## headings, - lists, **bold** and [links](https://…).

import type { ReactNode } from "react";

const MARKS = /(\*\*[^*]+\*\*|\[[^\]]+\]\(https:\/\/[^)\s]+\))/;

function withMarks(line: string): ReactNode[] {
  return line.split(MARKS).map((part, at) => {
    if (part.startsWith("**") && part.endsWith("**")) return <b key={at}>{part.slice(2, -2)}</b>;
    const link = /^\[([^\]]+)\]\((https:\/\/[^)\s]+)\)$/.exec(part);
    if (!link) return part;
    return (
      <a key={at} href={link[2]} target="_blank" rel="noreferrer">
        {link[1]}
      </a>
    );
  });
}

export function PaperText({ text }: { text: string }) {
  return text.split(/\n{2,}/).map((block, at) => {
    if (block.startsWith("## ")) return <h2 key={at}>{block.slice(3)}</h2>;
    if (!block.startsWith("- ")) return <p key={at}>{withMarks(block)}</p>;
    return (
      <ul key={at}>
        {block.split("\n").map((line, item) => (
          <li key={item}>{withMarks(line.slice(2))}</li>
        ))}
      </ul>
    );
  });
}
