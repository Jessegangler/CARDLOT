"""Builds the one-person seller's messy Excel sheet: everything typed into one column, on one tab."""

from pathlib import Path

from openpyxl import Workbook

# (what it is, paid, when, sold?, sold for, notes) typed the way it was typed, mixed styles and all
ROWS = [
    ("2020 Prizm Justin Herbert RC #325 PSA 10", "$145.00", "3/2/26", "", "", "listed"),
    ("2018 Topps Chrome Shohei Ohtani Rookie #150 raw NM", 62, "April 4", "", "", ""),
    ("2019 Bowman Chrome Wander Franco 1st auto /499", "$1,234.50", "2026-05-11", "", "", "in the safe"),
    ("Luka Doncic 2018-19 Donruss Rated Rookie #177", 88.0, "6/1/26", "", "", ""),
    ("2021 Mosaic Trevor Lawrence RC silver", "12", "6/1/26", "", "", ""),
    ("2022 Topps Julio Rodríguez RC #44", "N/A", "", "", "", "gift from a friend - cost nothing"),
    (),
    ("1987 Topps Barry Bonds #320", 40, "7/19/26", "", "", "lot of 5, $40 for all of them"),
    ("1987 Topps Mark McGwire #366", "", "", "", "", "same lot"),
    ("1987 Topps Bo Jackson #170", "", "", "", "", "same lot"),
    ("1987 Topps Will Clark #420", "", "", "", "", "same lot"),
    ("1987 Topps Greg Maddux #70T", "", "", "", "", "same lot"),
    (),
    ("2017 Panini Prizm Patrick Mahomes II RC #269 BGS 9", "$410.00", "Aug 2 2026", "", "", "DO NOT SELL under 500"),
    ("Ken Griffey Jr 1989 Upper Deck #1 rookie", 55.25, "8/2/26", "", "N/A", ""),
    ("2023 Panini Select Victor Wembanyama RC", "30.00", "9/14/26", "", "", "??"),
    ("2021 Topps Chrome Ronald Acuna Jr refractor", "$25.00", "1/8/26", "x", "$60.00", ""),
    ("2020 Prizm Joe Burrow RC #307", 95, "2/2/26", "yes", "150", ""),
]


def build(folder: Path) -> Path:
    book = Workbook()
    sheet = book.active
    sheet.title = "Sheet1"
    for title in (["MY CARDS (updated nov 1)"], ["ebay stuff - dont delete!!"], []):
        sheet.append(title)
    sheet.append(["What it is", "Paid", "got it", "SOLD?", "sold $", "notes"])
    for row in ROWS:
        sheet.append(list(row))
    sheet.append([])
    sheet.append(["TOTAL PAID", "$2,196.75"])
    path = folder / "my cards FINAL (2).xlsx"
    book.save(path)
    return path
