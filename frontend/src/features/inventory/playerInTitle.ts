/**
 * Finds the player's name in a card title. Bulk add fills in its Player box with it while the title is typed, and Card
 * details uses it to put a new sport on all of the player's cards.
 *
 * There is no list of players to look names up in, so this works the other way round: it crosses out everything a
 * card title is known to hold besides the player (years, card numbers, brands, sets, colours, teams, grades) and the
 * words left standing together are the name. A word missing from the lists below can end up in the name; add it there.
 */

/** Lowercase words and phrases that are not part of a name. A space also matches a hyphen ("All-Star"). */
const CARD_WORDS = [
  // Brands and sets
  ..."topps, panini, bowman's best, bowman, donruss, upper deck, fleer, skybox, leaf, score, o pee chee".split(", "),
  ..."chrome, prizm, prizms, optic, select, mosaic, finest, heritage, archives, stadium club, gypsy queen".split(", "),
  ..."allen & ginter, allen and ginter, ginter, contenders, national treasures, immaculate, flawless".split(", "),
  ..."spectra, obsidian, phoenix, origins, certified, absolute, playoff, prestige, chronicles, hoops, revolution".split(
    ", ",
  ),
  ..."noir, one and one, crown royale, elite, luminance, illusions, zenith, court kings, tribute, museum".split(", "),
  ..."inception, topps sterling, bowman sterling, triple threads, definitive, dynasty, cosmic, big league, opening day, topps holiday, topps now, edition".split(
    ", ",
  ),
  ..."update, flagship, series, series one, series two, traded, collector kit, collection, sp authentic, spx, sp".split(
    ", ",
  ),
  ..."ultra, metal universe, metal, stars, star, signature class, clearly, draft picks, draft, prospects, prospect".split(
    ", ",
  ),
  // Inserts and subsets
  ..."future stars, sweet strokes, finishers, rated rookie, rated rookies, young guns, all star, all stars".split(", "),
  ..."all time, all pro, hall of fame, hof, downtown, kaboom, color blast, fireworks, fast break, diamond kings".split(
    ", ",
  ),
  ..."rookie ticket, ticket, rookie class, rookie cup, gold cup, case hit, insert, league leaders, mvp".split(", "),
  ..."home run challenge, dynamic duals, monopoly, extraterrestrial talent, record breakers, team card, checklist, concourse, premier level, club level, courtside".split(
    ", ",
  ),
  ..."field level, mezzanine, die cut, image variation, variation, short print, ssp".split(", "),
  ..."levitation, rare, common, mystical, anniversary, rookie debut, debut, magnitude, brilliance, fanatical".split(
    ", ",
  ),
  ..."fanaticals, fortune, serenity, sensational, supernatural, mirrors, mirror, first, vip, metallized, tc, rwb".split(
    ", ",
  ),
  ..."trade in, power packed, cookie back, contemporary marks, phoenician penmanship, future threads, glass canvas".split(
    ", ",
  ),
  ..."through the years, smoking guns, wildcard, shredders, greatness loading, bowman u, clubhouse collection".split(
    ", ",
  ),
  // Parallels and finishes
  ..."base, parallel, refractor, refractors, xfractor, x fractor, superfractor, holo, foil, foilboard".split(", "),
  ..."rainbow, mojo, shimmer, cracked ice, ice, wave, raywave, lava, sapphire, speckle, sparkle, hyper, disco".split(
    ", ",
  ),
  ..."scope, tiger stripe, zebra, velocity, laser, lazer, pulsar, reactive, camo, checkerboard, oil spill".split(", "),
  ..."atomic, prism, prismatic, sepia, negative, neon, tie dye, snakeskin, choice, genesis, border, vintage".split(
    ", ",
  ),
  ..."stock, independence day, printing plate, red, orange, yellow, purple, pink, teal, aqua, fuchsia, magenta".split(
    ", ",
  ),
  ..."cyan, gold, silver, bronze, platinum, navy, royal blue, emerald, ruby".split(", "),
  // Condition, features and listing words
  ..."rookie, rookies, rc, rpa, auto, autos, autograph, autographs, autographed, signed, signature, signatures".split(
    ", ",
  ),
  ..."on card, sticker, patch, jersey, relic, memorabilia, numbered, serial, psa, bgs, sgc, cgc, beckett".split(", "),
  ..."gem mint, gem, mint, near mint, nm, mt, graded, raw, slab, card, cards, lot, the, of, and, with, in, no".split(
    ", ",
  ),
  // Sports and leagues
  ..."baseball, basketball, football, hockey, soccer, mlb, nba, nfl, nhl, wnba, mls, ufc, wwe, ncaa".split(", "),
];

const TEAM_CITIES =
  "arizona, atlanta, baltimore, boston, brooklyn, buffalo, carolina, charlotte, chicago, cincinnati, cleveland, " +
  "colorado, columbus, dallas, denver, detroit, golden state, green bay, houston, indiana, indianapolis, " +
  "jacksonville, kansas city, las vegas, los angeles, la, memphis, miami, milwaukee, minnesota, nashville, " +
  "new england, new jersey, new orleans, new york, ny, oakland, oklahoma city, okc, orlando, philadelphia, " +
  "phoenix, pittsburgh, portland, sacramento, san antonio, san diego, san francisco, seattle, st. louis, st louis, " +
  "tampa bay, tennessee, texas, toronto, utah, vegas, washington";

/** Two nicknames are also first names of players people collect: Magic Johnson and Jazz Chisholm. */
const TEAM_NICKNAMES =
  // MLB
  "angels, astros, athletics, blue jays, braves, brewers, cardinals, cubs, diamondbacks, dodgers, giants, " +
  "guardians, indians, mariners, marlins, mets, nationals, orioles, padres, phillies, pirates, rangers, rays, " +
  "red sox, reds, rockies, royals, tigers, twins, white sox, yankees, " +
  // NBA and WNBA
  "76ers, sixers, bucks, bulls, cavaliers, cavs, celtics, clippers, grizzlies, hawks, heat, hornets, " +
  "jazz(?! chisholm), kings, knicks, lakers, magic(?! johnson), mavericks, mavs, nets, nuggets, pacers, pelicans, " +
  "pistons, raptors, rockets, spurs, suns, thunder, timberwolves, trail blazers, blazers, warriors, wizards, " +
  "aces, fever, liberty, lynx, mystics, sparks, " +
  // NFL
  "49ers, bears, bengals, bills, broncos, browns, buccaneers, bucs, chargers, chiefs, colts, commanders, cowboys, " +
  "dolphins, eagles, falcons, jaguars, jets, lions, packers, panthers, patriots, raiders, rams, ravens, redskins, " +
  "saints, seahawks, steelers, texans, titans, vikings, " +
  // NHL
  "avalanche, blackhawks, blue jackets, blues, bruins, canadiens, canucks, capitals, devils, ducks, flames, flyers, " +
  "golden knights, hurricanes, islanders, kraken, maple leafs, oilers, penguins, predators, red wings, sabres, " +
  "senators, sharks, stars, wild, lightning";

/** Colours that are also common surnames: a colour after a lone first name is the surname (Jalen Green). */
const SURNAME_COLORS = new Set(["green", "brown", "white", "black", "gray", "blue"]);
/** Small words that belong to the surname after them (Elly De La Cruz, Amon-Ra St. Brown). */
const SURNAME_PREFIXES = new Set(["de", "la", "del", "van", "von", "der", "st", "st."]);
const NAME_SUFFIXES = new Set(["jr", "jr.", "sr", "sr.", "ii", "iii", "iv"]);
/** Jung Hoo Lee has three parts. More than that means a word we don't know is stuck to the name. */
const MOST_NAME_PARTS = 3;

/** Matches any of the comma-separated or listed phrases as whole words, longest first. */
function phrasePattern(phrases: string[]): string {
  const longestFirst = [...phrases].sort((a, b) => b.length - a.length);
  return longestFirst.map((phrase) => phrase.replace(/\./g, "\\.").replace(/(?<!\?!) /g, "[\\s-]+")).join("|");
}

const TEAM = `(?:(?:${phrasePattern(TEAM_CITIES.split(", "))})\\s+)?(?:${phrasePattern(TEAM_NICKNAMES.split(", "))})`;
const NOT_A_NAME = new RegExp(`(?<![\\p{L}\\d'.])(?:${TEAM}|${phrasePattern(CARD_WORDS)})(?![\\p{L}\\d'])`, "giu");

// Marks left in the title where something was crossed out.
const GAP = "|";
const DASH = "~";
const CARD_NUMBER = "#";

interface NameCandidate {
  parts: string[];
  afterDash: boolean;
  beforeCardNumber: boolean;
}

/** The player's name in `title`, or "" when there isn't a clear one yet. */
export function playerInTitle(title: string): string {
  const candidates = nameCandidates(crossOutCardWords(title));
  const fullNames = candidates.filter((candidate) => candidate.parts.length > 1);
  // "Set - Player #1" is how our titles are written, so a name after the dash beats one elsewhere.
  const best = fullNames.find((candidate) => candidate.afterDash) ?? fullNames[0];
  if (best) return tidyCapitals(trimToName(best));
  // One word is only a name when it stands exactly where the player goes: "- Ichiro #51".
  const oneName = candidates.find((candidate) => candidate.afterDash && candidate.beforeCardNumber);
  return oneName ? tidyCapitals(oneName.parts) : "";
}

const TEAM_IN_TITLE = new RegExp(`(?<![\\p{L}\\d'.])${TEAM}(?![\\p{L}\\d'])`, "giu");
/** Nicknames that are mostly card words ("Future Stars"): a team only with its city in front. */
const CITY_NEEDED = new Set(["stars", "star"]);

/** The team named in `title` ("Detroit Lions", "Lakers"), tidied, or "" when the title names none. */
export function teamInTitle(title: string): string {
  for (const [found] of title.replace(/[‘’]/g, "'").matchAll(TEAM_IN_TITLE)) {
    if (!CITY_NEEDED.has(found.toLowerCase())) return tidyCapitals(found.split(/[\s-]+/));
  }
  return "";
}

/**
 * The Player box after the title changes. It follows the title until someone types their own name in it;
 * a name typed by hand is never replaced.
 */
export function playerAfterTitleChange(row: { title: string; player: string }, newTitle: string): string {
  const typedByHand = row.player.trim() !== "" && row.player !== playerInTitle(row.title);
  return typedByHand ? row.player : playerInTitle(newTitle);
}

function crossOutCardWords(title: string): string {
  return title
    .replace(/[‘’]/g, "'")
    .replace(/[|~]/g, " ")
    .replace(NOT_A_NAME, GAP)
    .replace(/#\S*/g, CARD_NUMBER)
    .replace(/\s[-–—]+(?=\s|$)/g, DASH)
    .replace(/\S*\d\S*/g, GAP)
    .replace(/[^\p{L}\p{M}\s'.\-|~#]/gu, GAP);
}

/** Splits what is left into runs of words that stand together. */
function nameCandidates(crossedOut: string): NameCandidate[] {
  const candidates: NameCandidate[] = [];
  let parts: string[] = [];
  let prefix = "";
  let afterDash = false;

  const endRun = (mark: string) => {
    if (parts.length) candidates.push({ parts, afterDash, beforeCardNumber: mark === CARD_NUMBER });
    parts = [];
    prefix = "";
    afterDash = mark === DASH;
  };

  for (const word of crossedOut.match(/[|~#]|\p{L}[\p{L}\p{M}'.-]*/gu) ?? []) {
    const lower = word.toLowerCase();
    if (word === GAP || word === DASH || word === CARD_NUMBER) endRun(word);
    else if (NAME_SUFFIXES.has(lower) && parts.length) parts[parts.length - 1] += ` ${word}`;
    else if (SURNAME_COLORS.has(lower) && !prefix && parts.length !== 1) endRun(GAP);
    else if (SURNAME_PREFIXES.has(lower) && parts.length) prefix += `${word} `;
    else {
      parts.push(prefix + word);
      prefix = "";
    }
  }
  endRun(GAP);
  return candidates;
}

/** Drops unknown words stuck to the name: the name sits next to the card number, or else comes first. */
function trimToName({ parts, beforeCardNumber }: NameCandidate): string[] {
  if (parts.length <= MOST_NAME_PARTS) return parts;
  return beforeCardNumber ? parts.slice(-2) : parts.slice(0, 2);
}

/** Capitalizes a name typed in all small or all capital letters. Mixed capitals (LeBron, McDavid) are kept. */
function tidyCapitals(parts: string[]): string {
  const name = parts.join(" ");
  if (name !== name.toLowerCase() && name !== name.toUpperCase()) return name;
  return name.split(" ").map(tidyWord).join(" ");
}

function tidyWord(word: string): string {
  const isInitials = /^(\p{L}\.)+\p{L}?$/u.test(word) || /^[a-z]j$/i.test(word) || /^i{2,3}$|^iv$/i.test(word);
  if (isInitials) return word.toUpperCase();
  return word
    .toLowerCase()
    .replace(/(^|[-'])\p{L}/gu, (start) => start.toUpperCase())
    .replace(/^Mc\p{L}/u, (start) => "Mc" + start.slice(-1).toUpperCase());
}
