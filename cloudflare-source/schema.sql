CREATE TABLE cookbook_settings (id INTEGER PRIMARY KEY CHECK(id=1), photos_enabled INTEGER NOT NULL DEFAULT 0 CHECK(photos_enabled IN (0,1)));

CREATE TABLE daily_file_usage (day TEXT PRIMARY KEY, class_a INTEGER NOT NULL DEFAULT 0 CHECK(class_a BETWEEN 0 AND 28000), class_b INTEGER NOT NULL DEFAULT 0 CHECK(class_b BETWEEN 0 AND 290000), backups INTEGER NOT NULL DEFAULT 0 CHECK(backups BETWEEN 0 AND 3));

CREATE TABLE editor_keys (id TEXT PRIMARY KEY, label TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('editor','admin')), active INTEGER NOT NULL DEFAULT 1);

CREATE TABLE managed_objects (object_key TEXT PRIMARY KEY, bytes INTEGER NOT NULL CHECK(bytes>=0), created_at INTEGER NOT NULL);

CREATE TABLE published_changes (seq INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL, before_body TEXT, after_revision INTEGER NOT NULL, title TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, undone_at TEXT);

CREATE TABLE rate_limits (bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL);

CREATE TABLE recipes (slug TEXT PRIMARY KEY, body TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1);

CREATE TABLE revisions (slug TEXT NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(slug,revision));

CREATE TABLE sessions (hash TEXT PRIMARY KEY, key_id TEXT NOT NULL REFERENCES editor_keys(id), expires INTEGER NOT NULL);

CREATE TABLE storage_guard (id INTEGER PRIMARY KEY CHECK(id=1), managed_bytes INTEGER NOT NULL DEFAULT 0 CHECK(managed_bytes>=0), text_bytes INTEGER NOT NULL DEFAULT 0 CHECK(text_bytes>=0));

CREATE TABLE submissions (id TEXT PRIMARY KEY, slug TEXT NOT NULL, body TEXT NOT NULL, base_revision INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE UNIQUE INDEX editor_key_hash ON editor_keys(hash);

CREATE INDEX rate_expiry ON rate_limits(expires);

CREATE INDEX recipes_photo_idx ON recipes(json_extract(body,'$.photo'));

CREATE INDEX session_expiry ON sessions(expires);

CREATE INDEX session_key ON sessions(key_id);

CREATE INDEX submissions_pending_idx ON submissions(status,created_at);

CREATE INDEX submissions_status ON submissions(status,created_at);

CREATE TRIGGER budget_published_changes_delete AFTER DELETE ON published_changes BEGIN UPDATE storage_guard SET text_bytes=text_bytes-(length(CAST(COALESCE(OLD.before_body,'') AS BLOB))+256) WHERE id=1; END;

CREATE TRIGGER budget_published_changes_insert AFTER INSERT ON published_changes BEGIN UPDATE storage_guard SET text_bytes=text_bytes+length(CAST(COALESCE(NEW.before_body,'') AS BLOB))+256 WHERE id=1; END;

CREATE TRIGGER budget_published_changes_update AFTER UPDATE ON published_changes BEGIN UPDATE storage_guard SET text_bytes=text_bytes+(length(CAST(COALESCE(NEW.before_body,'') AS BLOB))+256)-(length(CAST(COALESCE(OLD.before_body,'') AS BLOB))+256) WHERE id=1; END;

CREATE TRIGGER budget_recipes_delete AFTER DELETE ON recipes BEGIN UPDATE storage_guard SET text_bytes=text_bytes-(length(CAST(COALESCE(OLD.body,'') AS BLOB))+256) WHERE id=1; END;

CREATE TRIGGER budget_recipes_insert AFTER INSERT ON recipes BEGIN UPDATE storage_guard SET text_bytes=text_bytes+length(CAST(COALESCE(NEW.body,'') AS BLOB))+256 WHERE id=1; END;

CREATE TRIGGER budget_recipes_update AFTER UPDATE ON recipes BEGIN UPDATE storage_guard SET text_bytes=text_bytes+(length(CAST(COALESCE(NEW.body,'') AS BLOB))+256)-(length(CAST(COALESCE(OLD.body,'') AS BLOB))+256) WHERE id=1; END;

CREATE TRIGGER budget_revisions_delete AFTER DELETE ON revisions BEGIN UPDATE storage_guard SET text_bytes=text_bytes-(length(CAST(COALESCE(OLD.body,'') AS BLOB))+256) WHERE id=1; END;

CREATE TRIGGER budget_revisions_insert AFTER INSERT ON revisions BEGIN UPDATE storage_guard SET text_bytes=text_bytes+length(CAST(COALESCE(NEW.body,'') AS BLOB))+256 WHERE id=1; END;

CREATE TRIGGER budget_revisions_update AFTER UPDATE ON revisions BEGIN UPDATE storage_guard SET text_bytes=text_bytes+(length(CAST(COALESCE(NEW.body,'') AS BLOB))+256)-(length(CAST(COALESCE(OLD.body,'') AS BLOB))+256) WHERE id=1; END;

CREATE TRIGGER budget_submissions_delete AFTER DELETE ON submissions BEGIN UPDATE storage_guard SET text_bytes=text_bytes-(length(CAST(COALESCE(OLD.body,'') AS BLOB))+256) WHERE id=1; END;

CREATE TRIGGER budget_submissions_insert AFTER INSERT ON submissions BEGIN UPDATE storage_guard SET text_bytes=text_bytes+length(CAST(COALESCE(NEW.body,'') AS BLOB))+256 WHERE id=1; END;

CREATE TRIGGER budget_submissions_update AFTER UPDATE ON submissions BEGIN UPDATE storage_guard SET text_bytes=text_bytes+(length(CAST(COALESCE(NEW.body,'') AS BLOB))+256)-(length(CAST(COALESCE(OLD.body,'') AS BLOB))+256) WHERE id=1; END;

CREATE TRIGGER managed_object_delete AFTER DELETE ON managed_objects BEGIN UPDATE storage_guard SET managed_bytes=managed_bytes-OLD.bytes WHERE id=1; END;

CREATE TRIGGER managed_object_insert AFTER INSERT ON managed_objects BEGIN UPDATE storage_guard SET managed_bytes=managed_bytes+NEW.bytes WHERE id=1; END;

CREATE TRIGGER managed_object_limit BEFORE INSERT ON managed_objects WHEN (SELECT managed_bytes FROM storage_guard WHERE id=1)+NEW.bytes>9400000000 BEGIN SELECT RAISE(ABORT,'Cookbook file storage limit reached'); END;

CREATE TRIGGER record_recipe_insert AFTER INSERT ON recipes BEGIN INSERT OR IGNORE INTO revisions(slug,revision,body) VALUES(NEW.slug,NEW.revision,NEW.body); END;

CREATE TRIGGER record_recipe_update AFTER UPDATE ON recipes BEGIN INSERT INTO revisions(slug,revision,body) VALUES(NEW.slug,NEW.revision,NEW.body); END;

CREATE TRIGGER text_budget_limit BEFORE UPDATE OF text_bytes ON storage_guard WHEN NEW.text_bytes>20000000 AND NEW.text_bytes>OLD.text_bytes BEGIN SELECT RAISE(ABORT,'Cookbook text storage limit reached'); END;

INSERT INTO cookbook_settings(id,photos_enabled) VALUES(1,0);
INSERT INTO storage_guard(id,managed_bytes,text_bytes) VALUES(1,0,0);

CREATE TABLE IF NOT EXISTS analytics_daily (
 day TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('page','browser','recipe')),
 slug TEXT NOT NULL DEFAULT '',
 hits INTEGER NOT NULL DEFAULT 0 CHECK(hits BETWEEN 0 AND 10000),
 PRIMARY KEY(day,kind,slug)
);
CREATE INDEX IF NOT EXISTS analytics_kind_day ON analytics_daily(kind,day);
