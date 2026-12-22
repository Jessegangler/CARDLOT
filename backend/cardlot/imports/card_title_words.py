"""The hobby's own words, for card_title.py: makers, sets, inserts, and the words that name a parallel.

Players and teams are in ``data/players.csv`` and ``data/teams.csv``. Add a line there, or a word here, when titles
use one the app does not know; until then the field stays blank.
"""

from __future__ import annotations

# Leaf and Score are left out: in a title they are usually other words ("Green Leaf Foil").
MAKERS = ("Topps", "Panini", "Upper Deck", "Fleer", "Skybox", "Donruss", "Wild Card")

# Sets, as a title writes them -> as the app keeps them. Read right after the maker or the year.
SETS = {
    name.casefold(): name
    for name in (
        "Absolute;Allen & Ginter;Archives;Black;Bowman;Bowman Chrome;Bowman Draft;Bowman Inception;Bowman Sterling;"
        "Bowman University Chrome;Capstone;Certified;Chrome;Chrome Platinum Anniversary;Chrome Update Series;"
        "Chronicles;Classics;Clearly Donruss;Collector Kit;Contenders;Cosmic Chrome;Donruss;Donruss Optic;"
        "Elite Extra Edition;Finest;Flagship;Gypsy Queen;Heritage;Heritage High Number;Holiday;Hoops;Illusions;"
        "Inception;Legacy;Living Set;Metal;Mosaic;Museum Collection;National Treasures;NBA Hoops;Now;Optic;Origins;"
        "Phoenix;Prizm;Prizm Mosaic;Prizm Draft Picks;Prospect Edition;Revolution;Rookies & Stars;Select;Series 1;"
        "Series 2;Spotlight 70;Stadium Club;Stadium Club Chrome;Sterling;Tribute;Triple Threads;Ultra;Update;"
        "Update Series;Z-Force"
    ).split(";")
} | {
    "allen & ginter's": "Allen & Ginter",
    "bowman chrome u": "Bowman University Chrome",
    "bowman chrome university": "Bowman University Chrome",
    "museum": "Museum Collection",
    "stadium": "Stadium Club",
    "z force": "Z-Force",
    "zforce": "Z-Force",
}
# Sets whose name is clear anywhere in a title. The others are also everyday words or parallels.
SETS_CLEAR_ANYWHERE = (
    "Bowman;Bowman Chrome;Bowman Chrome U;Bowman Chrome University;Bowman Draft;Bowman Inception;Bowman Sterling;"
    "Bowman University Chrome;Donruss;Donruss Optic;Heritage High Number;National Treasures;NBA Hoops;Optic"
).split(";")
# Set names that mean one maker, with the years that is true for.
MAKER_OF_SET = {
    "bowman": ("Topps", 1989, 2100),
    "donruss": ("Panini", 2010, 2025),
    "contenders": ("Panini", 2010, 2025),
}

# Inserts and subsets, for titles without the usual "set - insert player #number" order.
INSERTS = (
    "8-Bit Ballers;8 Bit Ballers;Activators;All Aces;Clubhouse Collection;Contemporary Marks;Daily Dribble;"
    "Diamond Kings;Fanaticals;Finest Finishers;Fortune 15;Future Stars;Generation Now;Glass Canvas;Go Time;"
    "Greatness Loading;Havoc Marks;Hobby Stars;Levitation;Major League Material;MVP Vault;New School;Oil Spill;"
    "Phoenician Penmanship;Power Players;Prestigious Picks;Rated Rookie;Real One;Rise to Stardom;"
    "Rookie Debut;Sensational Signatures;Serenity;Smoking Guns;Stars of the NBA;Stars of MLB;Supernatural;"
    "Sweet Strokes;Talent Tracker;The Daily Dribble;Titans of the Game;Young Guns;Young Kings"
).split(";")

# Parallels named by a phrase, which its words alone would not give away.
PARALLEL_PHRASES = (
    "Basketball Refractor;Escher Squares Parallel;Green & Pink Polka Dots;Opening Day;Season Tip-Off;Spring Training;"
    "Tye Dye;White Line Border on Front;X Fractor;X Fractors"
).split(";")
# Colours and finishes: a parallel's name has at least one of these...
PARALLEL_WORDS = frozenset(
    "aqua black blue bronze gold green lime magenta orange pink purple red rwb sepia silver teal white yellow "
    "atomic bandana bicentennial bubbles confetti cracked diamante diamond diamonds foilboard geometric glitter "
    "hyper holo holofoil holographic ice lava leaf mojo mini-diamond pattern pulsar prism prizm rainbow raywave "
    "refractor refractors sandglitter scope shimmer shock sparkle speckle speckled splat superfractor velocity "
    "wave winter x-fractor x-fractors xfractor xfractors zebra".split()
)
# ...and these only with one of them.
PARALLEL_HELPERS = frozenset(
    "& and border bordered box chrome dark die-cut foil holiday light mega metallic mirror press proof ray scale sky "
    "true".split()
)
# Colours that are also last names ("Mike White"), so alone they say nothing when the player is not known.
COLOURS_AND_LAST_NAMES = frozenset("black blue gold green silver white".split())

# Words that are never part of a player's name, for reading a name the app does not know.
NOT_A_NAME = frozenset(
    "a all all-star allstar an and base card cards checklist club collection common draft edition finest first future "
    "gold insert kings leaders league legends lot materials mvp mystical now of on pack patch pick picks player "
    "players power prospect prospects rare rated relic relics retro rookie rookies series sp stars set the uncommon "
    "young vip vips xr".split()
)
LAST_NAME_PREFIXES = frozenset("da de del della di la le st st. van von".split())
NAME_SUFFIXES = frozenset("jr jr. sr sr. ii iii iv".split())
