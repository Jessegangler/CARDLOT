/**
 * Putting a sport on every card of one player. Cards have no player field, only a title, so the name is worked out
 * from the title and shown in Card details, where it can be corrected before saving. Pure functions.
 */

import { MULTI_SPORT } from "./cardEditLogic";

/** The server refuses shorter names: they would match far too many titles. */
const SHORTEST_NAME = 3;

/** Title words that are a brand, set, sport or variation, never part of a player's name. */
const NOT_A_NAME = new Set(
  (
    "topps panini bowman donruss optic prizm select mosaic chrome upper deck fleer score leaf hoops contenders " +
    "heritage finest stadium club update series one two draft picks national treasures immaculate flawless " +
    "obsidian spectra phoenix revolution absolute certified prestige chronicles instant now cosmic sapphire " +
    "merlin museum tribute tier inception sterling gallery allen ginter gypsy queen archives opening day " +
    "o-pee-chee opc sp spx authentic young guns the cup black diamond ultra skybox metal universe court kings " +
    "origins luminance illusions photogenic zenith rookies stars playoff elite noir signature signatures " +
    "nba wnba nfl mlb nhl ufc wwe ncaa f1 baseball basketball football hockey soccer golf tennis racing " +
    "refractor xfractor silver gold red blue green orange purple pink white yellow bronze ruby emerald holo " +
    "foil shimmer wave ice cracked scope disco velocity hyper fast break lazer laser speckle mojo atomic aqua " +
    "teal rainbow parallel insert base rookie rookies rated rc card auto autograph autographs autographed " +
    "patch relic jersey memorabilia numbered case hit ssp short print variation graded psa bgs sgc cgc gem " +
    "mint 1st first edition edition test"
  ).split(" "),
);

/** Words that join a first name to the surname, as in "Elly De La Cruz". */
const JOINS_SURNAME = new Set(["de", "la", "del", "der", "van", "von", "st.", "st", "da", "dos", "di", "le"]);
const SUFFIX = /^(jr|sr|ii|iii|iv)\.?$/i;
const NAME_WORD = /^[\p{L}][\p{L}.'’-]*$/u;

/** The likely player in a title like "2025 Topps Chrome VJ Edgecombe #250 (RC)", or "" when none stands out. */
export function playerInTitle(title: string): string {
  const words = title.replace(/[(),/]/g, " ").split(/\s+/);
  const couldBeName = (word: string | undefined) =>
    word !== undefined && NAME_WORD.test(word) && !NOT_A_NAME.has(word.toLowerCase());
  const start = words.findIndex((word, index) => couldBeName(word) && couldBeName(words[index + 1]));
  if (start < 0) return "";
  let end = start + 1;
  while (JOINS_SURNAME.has(words[end].toLowerCase()) && couldBeName(words[end + 1])) end += 1;
  if (SUFFIX.test(words[end + 1] ?? "")) end += 1;
  return words.slice(start, end + 1).join(" ");
}

/** The name to send with a new sport, or null when the sport belongs on this one card only. */
export function playerToUpdate(sport: string, player: string): string | null {
  const name = player.trim();
  // A multi-sport card says nothing about the player's other cards, and neither does clearing the sport.
  if (sport === "" || sport === MULTI_SPORT || name.length < SHORTEST_NAME) return null;
  return name;
}
