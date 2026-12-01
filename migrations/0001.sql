CREATE TABLE IF NOT EXISTS source_state (
  source_id TEXT PRIMARY KEY,
  recipe_hash TEXT NOT NULL,
  good_recipe_hash TEXT,
  status TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  due_at TEXT NOT NULL,
  good_hash TEXT,
  raw_hash TEXT,
  final_url TEXT,
  last_good_at TEXT
);
CREATE TABLE IF NOT EXISTS observations (
  observation_id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  recipe_hash TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  status TEXT NOT NULL,
  prior_hash TEXT,
  observed_hash TEXT,
  final_url TEXT,
  needs_review INTEGER NOT NULL CHECK(needs_review IN (0,1))
);
CREATE INDEX IF NOT EXISTS observations_source_time ON observations(source_id,checked_at DESC,observation_id);
CREATE TABLE IF NOT EXISTS monitor_lock (id INTEGER PRIMARY KEY CHECK(id=1), token TEXT, expires INTEGER NOT NULL);
INSERT OR IGNORE INTO monitor_lock VALUES(1,NULL,0);
