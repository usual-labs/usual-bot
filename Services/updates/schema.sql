-- Versions nobody should get any more: the iPhone app's screens by their ID, a Mac version by its number.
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

-- The Mac app's versions, added by Desktop/scripts/publish-update.mjs. `url` is where the app is, in a zip.
CREATE TABLE IF NOT EXISTS mac (
  version TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  words TEXT NOT NULL,
  made_from TEXT NOT NULL,
  at INTEGER NOT NULL
);

-- The Mac's betas, until each is promoted: only a Mac that asks for betas is told of them. A table of their own, so
-- a service from before betas can't offer one to everybody.
CREATE TABLE IF NOT EXISTS mac_betas (
  version TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  words TEXT NOT NULL,
  made_from TEXT NOT NULL,
  at INTEGER NOT NULL
);
