"""Refresh the read-only backup from the public published catalog."""
import datetime
import json
import pathlib
import re
import urllib.request

DEST = pathlib.Path("docs/data/live-recipes.json")
URL = "https://cookbook.spencer-family-cookbook.workers.dev/data/recipes.json"

def main():
    req = urllib.request.Request(URL, headers={"Accept": "application/json", "User-Agent": "SpencerCookbookBackup/1.0"})
    with urllib.request.urlopen(req, timeout=45) as response:
        raw = response.read(32_000_001)
    if len(raw) > 32_000_000:
        raise ValueError("Catalog exceeds backup size limit")
    recipes = json.loads(raw)["recipes"]
    if not isinstance(recipes, list) or not recipes:
        raise ValueError("Empty or invalid catalog")
    slugs = set()
    for recipe in recipes:
        slug = recipe["slug"]
        if not isinstance(slug, str) or not re.fullmatch(r"[a-z0-9][a-z0-9-]*", slug) or slug in slugs:
            raise ValueError("Invalid or duplicate slug")
        slugs.add(slug)
        for field in ("title", "category"):
            if not isinstance(recipe[field], str):
                raise ValueError("Invalid recipe")
        if not recipe["title"].strip() or (recipe.get("contributor") is not None and not isinstance(recipe["contributor"], str)):
            raise ValueError("Invalid title or contributor")
        for field in ("ingredients", "directions"):
            if not isinstance(recipe[field], list) or not all(isinstance(x, str) for x in recipe[field]):
                raise ValueError("Invalid recipe content")
    recipes.sort(key=lambda r: r["slug"])
    # A partial but syntactically valid response must not erase the saved collection.
    if DEST.exists():
        try:
            previous = json.loads(DEST.read_text(encoding="utf-8"))["recipes"]
        except (ValueError, KeyError, TypeError):
            previous = []
        if isinstance(previous, list) and len(recipes) < len(previous) * 0.9:
            raise ValueError("Unexpected catalog shrinkage; retain the previous backup and review manually")
    snapshot = {"recipes": recipes, "contributors": sorted({r["contributor"] for r in recipes if r.get("contributor")})}
    if DEST.exists():
        try:
            old = json.loads(DEST.read_text(encoding="utf-8"))
        except (ValueError, TypeError):
            old = {}
        if isinstance(old, dict) and all(old.get(k) == v for k, v in snapshot.items()):
            print("Backup already current")
            return
    snapshot["synced_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    tmp = DEST.with_suffix(".tmp")
    tmp.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(DEST)
    print(f"Saved {len(recipes)} published recipes")

if __name__ == "__main__":
    main()
