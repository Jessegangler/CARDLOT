"""Makes the big seller's 15,000-card export: baseball and Pokémon, their own SKUs, day-first dates.

Names are picked by a seeded generator. What a card cost depends only on its SKU number (the tiers below), so the
totals can be worked out by hand.
"""

import csv
import random
from pathlib import Path

CARDS = 15_000
# the ten best cards: (name, set, cost in dollars), SKU 1 to 10
CHASE = [
    ("Mickey Mantle (reprint auto)", "Topps Archives", 400),
    ("Charizard", "Base Set", 250),
    ("Ken Griffey Jr.", "Upper Deck", 180),
    ("Umbreon VMAX", "Evolving Skies", 320),
    ("Paul Skenes", "Topps Chrome", 95),
    ("Pikachu Illustrator (proxy)", "Promo", 60),
    ("Shohei Ohtani", "Bowman Chrome", 500),
    ("Lugia", "Neo Genesis", 150),
    ("Elly De La Cruz", "Topps Update", 75),
    ("Aaron Judge", "Bowman Draft", 220),
]
# (first SKU number of the tier, cost): 11-1,000 at $15, 1,001-5,000 at $2, the rest at 25 cents
TIERS = [(5_001, "0.25"), (1_001, "2.00"), (11, "15.00")]
SOLD_BEFORE_JUNE = range(1_001, 1_601)
NAMES = {
    "Baseball": ["Juan Soto", "Mike Trout", "Mookie Betts", "Bryce Harper", "Julio Rodríguez", "Gunnar Henderson"],
    "Pokémon": ["Eevee", "Gengar", "Snorlax", "Mewtwo", "Flabébé", "Squirtle"],
}
SETS = {"Baseball": ["Topps", "Bowman", "Donruss"], "Pokémon": ["151", "Obsidian Flames", "Silver Tempest"]}


def build(folder: Path) -> Path:
    rng = random.Random(442)
    rows = []
    for number in range(1, CARDS + 1):
        game = "Pokémon" if number % 3 == 0 else "Baseball"
        if number <= len(CHASE):
            name, card_set, cost = CHASE[number - 1]
            game = "Pokémon" if number in (2, 4, 6, 8) else "Baseball"
        else:
            name, card_set = rng.choice(NAMES[game]), rng.choice(SETS[game])
            cost = next(price for first, price in TIERS if number >= first)
        acquired = f"{rng.randint(1, 28):02d}/{rng.randint(1, 12):02d}/2025"
        status = "SOLD" if number in SOLD_BEFORE_JUNE else rng.choice(["listed", "in bin", "in bin"])
        rows.append(
            [f"BS-{number:05d}", game, name, card_set, acquired, f"{float(cost):.2f}", f"R{number % 40}", status]
        )
    rng.shuffle(rows)
    path = folder / "stack_export.csv"
    with path.open("w", newline="", encoding="utf-8-sig") as out:
        writer = csv.writer(out)
        writer.writerow(["SKU", "Game", "Card name", "Expansion / Set", "In (DD/MM/YYYY)", "Buy $", "Shelf", "State"])
        writer.writerows(rows)
    return path
