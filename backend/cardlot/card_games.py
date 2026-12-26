"""The best known trading card games, by the names people write in a sheet (#436)."""

from __future__ import annotations

# As GAMES in the frontend's kinds.ts has them. Any other game can be typed by hand.
GAMES = {
    "Pokémon": {"pokemon", "pokémon tcg", "pokemon tcg", "pkmn"},
    "Magic: The Gathering": {"magic", "mtg", "magic the gathering"},
    "Yu-Gi-Oh!": {"yugioh", "yu-gi-oh", "yu gi oh", "ygo", "yu-gi-oh! tcg"},
    "One Piece": {"one piece tcg", "one piece card game"},
    "Disney Lorcana": {"lorcana"},
    "Dragon Ball": {"dragon ball super", "dragon ball z", "dragonball"},
    "Digimon": {"digimon tcg", "digimon card game"},
    "Star Wars: Unlimited": {"star wars unlimited"},
    "Flesh and Blood": {"flesh & blood", "fab"},
    "Weiss Schwarz": {"weiß schwarz"},
}
_BY_WORDS = {words: game for game, others in GAMES.items() for words in {game.casefold(), *others}}


def game_named(words: str) -> str:
    """The game that a cell with only a game in it means, or "" when it isn't one we know."""
    return _BY_WORDS.get(" ".join(words.casefold().split()), "")
