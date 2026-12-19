-- Northgate Blood Centre: stock and holds. Sample data. Not for clinical use.
-- Stock never goes below zero. Holds carry no patient details.
CREATE TABLE stock (
  blood_group TEXT PRIMARY KEY CHECK (blood_group IN ('O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+')),
  position INTEGER NOT NULL UNIQUE,
  units INTEGER NOT NULL CHECK (units BETWEEN 0 AND 999),
  earliest_expiry TEXT CHECK (earliest_expiry IS NULL OR earliest_expiry GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  updated_at TEXT NOT NULL,
  first_serial INTEGER NOT NULL CHECK (first_serial BETWEEN 0 AND 9999),
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  seed_minutes_ago INTEGER NOT NULL DEFAULT 0 CHECK (seed_minutes_ago >= 0),
  seed_expires_in_days INTEGER NOT NULL DEFAULT 1 CHECK (seed_expires_in_days >= 1)
);

CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

INSERT INTO meta (key, value) VALUES ('stock_version', 1);

CREATE TABLE holds (
  reference TEXT PRIMARY KEY,
  request_ref TEXT NOT NULL,
  blood_group TEXT NOT NULL CHECK (blood_group IN ('O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+')),
  units INTEGER NOT NULL CHECK (units BETWEEN 1 AND 10),
  needed_by TEXT NOT NULL,
  caller_origin TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
  reason TEXT,
  unit_ids TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  decided_at TEXT,
  decision_id TEXT
);

CREATE UNIQUE INDEX holds_one_active_per_request ON holds (request_ref) WHERE status IN ('pending', 'approved');

CREATE INDEX holds_by_status ON holds (status, created_at);

CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  event TEXT NOT NULL,
  reference TEXT,
  detail TEXT NOT NULL DEFAULT '{}'
);
