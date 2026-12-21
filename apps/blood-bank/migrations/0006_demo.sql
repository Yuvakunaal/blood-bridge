-- Additive and repeatable. Each bank has its own database.
CREATE TABLE IF NOT EXISTS write_budget (
  client TEXT NOT NULL, action TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS budget_by_client ON write_budget(client, action, at);
CREATE INDEX IF NOT EXISTS budget_age ON write_budget(at);
CREATE TABLE IF NOT EXISTS client_salt (id INTEGER PRIMARY KEY, salt TEXT NOT NULL);
INSERT OR IGNORE INTO client_salt VALUES (1, hex(randomblob(32)));

-- One owner per confirmation, even when there are several group lines.
CREATE TABLE IF NOT EXISTS hold_clients (
  root TEXT PRIMARY KEY REFERENCES holds(reference) ON DELETE CASCADE,
  client TEXT NOT NULL, until_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS clients_pending ON hold_clients(client, until_ms);
CREATE TRIGGER IF NOT EXISTS five_pending BEFORE INSERT ON hold_clients
WHEN (SELECT COUNT(*) FROM hold_clients c WHERE c.client = NEW.client AND EXISTS (
  SELECT 1 FROM holds h WHERE h.status = 'pending'
  AND COALESCE(h.parent_reference,h.reference) = c.root
)) >= 5
BEGIN
  SELECT RAISE(ABORT, 'pending client limit');
END;

-- Keep the original constrained four-digit column. Carry the higher digits
-- forward when a range crosses 9999. Never recycle a retired range on reset.
CREATE TABLE IF NOT EXISTS serial_ranges (
  blood_group TEXT PRIMARY KEY REFERENCES stock(blood_group) ON DELETE CASCADE,
  base INTEGER NOT NULL, next_free INTEGER NOT NULL
);
INSERT OR IGNORE INTO serial_ranges SELECT blood_group, 0, first_serial + units FROM stock;
CREATE TRIGGER IF NOT EXISTS serial_start AFTER INSERT ON stock BEGIN
  INSERT INTO serial_ranges VALUES (NEW.blood_group, 0, NEW.first_serial + NEW.units);
END;
CREATE TRIGGER IF NOT EXISTS serial_advance AFTER UPDATE OF first_serial, units ON stock BEGIN
  UPDATE serial_ranges SET base = base + 10000 * (NEW.first_serial < OLD.first_serial),
    next_free = MAX(next_free, base + 10000 * (NEW.first_serial < OLD.first_serial) + NEW.first_serial + NEW.units)
  WHERE blood_group = NEW.blood_group;
END;
CREATE VIEW IF NOT EXISTS stock_live AS SELECT s.*, s.first_serial + r.base AS serial, r.next_free
  FROM stock s JOIN serial_ranges r USING (blood_group);
