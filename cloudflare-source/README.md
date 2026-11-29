# Cloudflare cookbook — recoverable source snapshot

Snapshot: 2026-11-29T19:45:55.603Z. This directory is outside GitHub Pages' deployed docs directory. It contains the production Worker, database schema, frontend and icon, without secret values, private submissions, editor credentials, or sessions. Update these copies whenever production code changes. This is a versioned source checkpoint, not an automatic source synchronization.

## Recovery

1. In the dedicated Cloudflare account, recreate a D1 database and private R2 bucket. Apply schema.sql to an empty database. Configure Worker bindings DB (D1), BUCKET (R2), ADMIN_KEY (secret), KEY_PEPPER (secret). Choose fresh strong secrets and recreate editor keys. Use the compatibility date 2026-11-28 and the daily cron 15 9 * * *.
2. Upload site/ files to the R2 site/ prefix. Copy cookbook.pdf from the repository root; build the reading-order PDF with scripts/build_reading_pdf.py (using requirements-dev.txt), then upload docs/cookbook-reading-order.pdf. Both PDFs belong under site/. Do not expose the R2 bucket publicly.
3. For a clean recovery, seed recipes(slug,body,revision) from docs/data/live-recipes.json, removing revision from each JSON body. The database triggers populate current revisions and track text storage. A recent private Cloudflare database snapshot can additionally recover unpublished submissions and revision history; restore those separately with the existing baseline triggers accounted for. Photos, when enabled, require their corresponding private R2 objects. No photo files exist at this checkpoint.
4. Deploy worker.mjs, enable its workers.dev hostname, and test public catalog, assets, editor access, backup and the transition-health endpoint. Update the original GitHub redirect and sync URL if the hostname changes. GitHub backup data is refreshed on a six-hour schedule; GitHub's published catalog alone is not a complete administrative backup.

## Admin analytics

The analytics_daily table holds anonymous daily counters for main-site page opens, estimated visiting browser-days, and recipe opens (once per recipe per page load). It does not store visitor IDs, IPs or user agents. Retain 90 days of daily aggregates. Restore this table from a private snapshot if available. Older snapshots may omit it. Traffic starts when the feature is enabled, and the read-only GitHub fallback is not measured. Current editor and collection counts are derived from their existing tables.
