// Pictures for the blank space at the bottom of the home page's side columns: a hobby pack, trading cards and a
// graded slab, just for the look. Our own made-up designs (no real cards, players or brands). Hidden from screen
// readers.

import "./home.css";

interface ShowcaseCard {
  ball: string;
  year: string;
  tag: string;
  name: string;
  team: string;
  /** Background colours, top to bottom. */
  colors: [string, string];
  /** "foil" gets the moving shine; "slab" is shown in a graded case. */
  kind?: "foil" | "slab";
}

const CARDS: ShowcaseCard[] = [
  { ball: "⚾", year: "2026", tag: "RC", name: "ROOKIE", team: "Diamond Club", colors: ["#1f4fd1", "#0a1f44"] },
  {
    ball: "🏀",
    year: "2025",
    tag: "/99",
    name: "NUMBERED",
    team: "Hardwood",
    colors: ["#d7263d", "#5e0b18"],
    kind: "foil",
  },
  {
    ball: "🏈",
    year: "2026",
    tag: "10",
    name: "GEM MINT",
    team: "Gridiron",
    colors: ["#0e7c86", "#07474d"],
    kind: "slab",
  },
  { ball: "🏒", year: "2024", tag: "AUTO", name: "SIGNED", team: "Blue Line", colors: ["#39415a", "#111827"] },
  {
    ball: "⚽",
    year: "2025",
    tag: "1/1",
    name: "ONE OF ONE",
    team: "Pitch",
    colors: ["#c9a227", "#6b5200"],
    kind: "foil",
  },
];

/** Static card-themed pictures for the blank space at the bottom of a side column. */
export function SideDecor({ side }: { side: "left" | "right" }) {
  const picks = side === "left" ? [CARDS[0], CARDS[1]] : [CARDS[2], CARDS[4]];
  return (
    <div className={`side-decor side-decor-${side}`} aria-hidden="true">
      {side === "left" ? <Pack /> : null}
      {picks.map((card, index) => (
        <div
          key={card.name}
          className={`showcase-card ${card.kind ?? ""}`}
          style={{
            ["--i" as string]: index === 0 ? -1 : 1,
            background: `linear-gradient(160deg, ${card.colors[0]}, ${card.colors[1]})`,
          }}
        >
          {card.kind === "slab" ? <div className="showcase-label">GEM MT {card.tag}</div> : null}
          <div className="showcase-top">
            <span>{card.year}</span>
            <span className="showcase-tag">{card.tag}</span>
          </div>
          <div className="showcase-ball">{card.ball}</div>
          <div className="showcase-name">
            <span>{card.name}</span>
            <small>{card.team}</small>
          </div>
        </div>
      ))}
      {side === "right" ? <Pack /> : null}
    </div>
  );
}

function Pack() {
  return (
    <div className="showcase-pack">
      <span className="showcase-pack-brand">CARDLOT</span>
      <span className="showcase-pack-sub">HOBBY PACK</span>
      <span className="showcase-pack-count">5 CARDS</span>
    </div>
  );
}
