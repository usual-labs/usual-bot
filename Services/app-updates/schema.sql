-- Versions of the iPhone app's screens that phones shouldn't get any more.
CREATE TABLE IF NOT EXISTS stops (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL
);

-- How many apps were on each version each day, and how many it didn't start on. Only totals: each app
-- counts once a day, as it looks for updates.
CREATE TABLE IF NOT EXISTS counts (
  day TEXT NOT NULL,
  app TEXT NOT NULL,
  version TEXT NOT NULL,
  apps INTEGER NOT NULL,
  failed INTEGER NOT NULL,
  PRIMARY KEY (day, app, version)
) WITHOUT ROWID;
