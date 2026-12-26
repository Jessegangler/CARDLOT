// A simple drawing of the page a step is about, with the spot to press marked. Drawn, not a photo of the screen: it
// follows the theme, reads well on a phone, and shows nobody's account.

export interface Picture {
  /** The page's own title. */
  page: string;
  rows: string[];
  /** What to press, in the words on the page. */
  button: string;
}

export function StepPicture({ page, rows, button }: Picture) {
  return (
    <figure className="step-picture">
      <div className="step-picture-page" role="img" aria-label={`The page “${page}”, with “${button}” marked`}>
        <div className="step-picture-bar">
          <i />
          <i />
          <i />
        </div>
        <b>{page}</b>
        {rows.map((row) => (
          <div key={row} className="step-picture-row">
            {row}
          </div>
        ))}
        <div className="step-picture-spot">
          <span>{button}</span>
          <em>◂ here</em>
        </div>
      </div>
      <figcaption>A drawing. The real page has more on it and can look a little different.</figcaption>
    </figure>
  );
}
