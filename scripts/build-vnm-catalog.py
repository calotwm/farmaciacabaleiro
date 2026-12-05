#!/usr/bin/env python3
"""
Builds data/vnm-gtin.json, the offline "barcode -> medicine" catalog used when an unknown box is
scanned. Source: a scrape of ANMAT's Vademécum Nacional de Medicamentos with GTIN, published in
github.com/MatiasMagliano/sisfarma (anmat-vademecum-scraper/data/<fecha>.csv, pipe-separated).

Usage: python3 -I scripts/build-vnm-catalog.py <path-to-csv> <fecha-AAAA-MM-DD>
"""
import ast
import json
import re
import sys

src, snapshot = sys.argv[1], sys.argv[2]
lines = open(src, encoding="utf-8-sig").read().splitlines()


def clean(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def title(text: str) -> str:
    # "BLISTER por 14 UNIDADES" -> "Blister por 14 unidades"
    text = clean(text).lower()
    return text[:1].upper() + text[1:]


items = {}
for line in lines[1:]:
    cols = line.split("|")
    if len(cols) < 16:
        continue
    gtin = cols[13].strip()
    if not re.fullmatch(r"\d{14}", gtin):
        continue
    # GTIN-14 with a leading 0 is the EAN-13 printed on the box.
    code = gtin[1:] if gtin.startswith("0") else gtin
    try:
        parts = ast.literal_eval(cols[15].strip()) if cols[15].strip().startswith("[") else []
    except (ValueError, SyntaxError):
        parts = []
    ingredients = " + ".join(title(p[0]) for p in parts if p and p[0]) or title(cols[14])
    strength = " + ".join(clean(f"{p[1]} {p[2]}").lower() for p in parts if len(p) >= 3 and p[1])
    name = clean(cols[2])
    items[code] = [
        clean(f"{name} {strength}")[:200],  # commercial name shown in the app
        ingredients[:200],
        strength[:120],
        title(cols[3])[:120],  # pharmaceutical form
        title(cols[4])[:120],  # presentation
        clean(cols[1])[:120],  # laboratory
    ]

json.dump(
    {
        "source": "ANMAT Vademécum Nacional de Medicamentos (scrape: github.com/MatiasMagliano/sisfarma)",
        "snapshot": snapshot,
        "fields": ["name", "activeIngredient", "concentration", "pharmaceuticalForm", "presentation", "laboratory"],
        "items": items,
    },
    open("data/vnm-gtin.json", "w", encoding="utf-8"),
    ensure_ascii=False,
    separators=(",", ":"),
)
print(f"{len(items)} codes written to data/vnm-gtin.json")
