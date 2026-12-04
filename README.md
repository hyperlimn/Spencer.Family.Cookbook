# Spencer Family Cookbook

The searchable digital edition of Kathy Spencer's family cookbook.

- **[Main cookbook](https://cookbook.spencer-family-cookbook.workers.dev/)** — browse, add and edit recipes, submit suggestions, and manage editor approvals.
- **[GitHub backup](https://hyperlimn.github.io/Spencer.Family.Cookbook/?backup=1)** — a read-only copy of the published recipe collection. The original GitHub link opens the main cookbook when it is available.

## How the backup works

GitHub Actions refreshes the published recipe catalog from the main cookbook every six hours and on pushes to the main branch. If the live catalog is unavailable or invalid, the last saved catalog is retained. The original recipe transcription is an additional fallback.

Make recipe changes in the main cookbook, not in GitHub. The retired submission Worker and its GitHub pull-request integration are no longer used. No personal GitHub access token is required for the backup workflow; it uses GitHub Actions' built-in token.

## Project structure

- `docs/` — the read-only GitHub Pages website and saved recipe catalog.
- `docs/data/live-recipes.json` — latest saved published collection.
- `content/recipes/` and `content/new-recipes/` — historical recipe transcriptions and contributions used to build the baseline fallback catalog.
- `scripts/` — catalog, PDF and live-backup tools.
- `cloudflare-source/` — versioned recovery source for the main cookbook; see its README for deployment and recovery.
- `cookbook.pdf` — source scan in printer-spread order.

## Run the backup locally

Requires Python 3.12 or newer.

```sh
python -m pip install -r requirements-dev.txt
python scripts/build_site.py
python scripts/build_reading_pdf.py
python -m http.server 8000 --directory docs
```

Open `http://localhost:8000/?backup=1`.

The build validates the baseline Markdown recipes and rejects duplicate slugs. To deliberately rebuild the original transcription, use `scripts/extract_catalog.py` and `scripts/import_recipes.py`. Do not re-import just to update the live backup.

## Deploy

Keep GitHub Pages configured to use GitHub Actions. The workflow builds the baseline catalog and PDF, refreshes the saved published catalog, and deploys `docs/`.

The GitHub backup does not contain unpublished submissions, editor keys, or private database history. Use the main cookbook's private backups for full administrative recovery.
