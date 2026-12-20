-- Additive: keeps every existing hold. Safe on a live database with history.
-- One pending or approved confirmation per request is already enforced by
-- holds_one_active_per_request (0003). A rejected or expired hold leaves room for a new one.
DROP TRIGGER IF EXISTS holds_request_guard;
DROP TRIGGER IF EXISTS holds_available_guard;
DROP INDEX IF EXISTS holds_request_history;
CREATE INDEX holds_request_history ON holds(request_ref) WHERE parent_reference IS NULL;

-- The review and the insert may overlap another confirmation or a stock edit.
-- Abort the whole batch, including any earlier lines and audit rows. A group with no
-- stock row has no units: the guard fails closed.
CREATE TRIGGER holds_available_guard BEFORE INSERT ON holds
WHEN NEW.status = 'pending' AND NEW.units > COALESCE((
  SELECT units FROM stock WHERE blood_group = NEW.blood_group
), 0) - (
  SELECT COALESCE(SUM(units), 0) FROM holds
  WHERE blood_group = NEW.blood_group AND status = 'pending'
)
BEGIN
  SELECT RAISE(ABORT, 'stock changed during confirmation');
END;
