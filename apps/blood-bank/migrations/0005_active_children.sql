-- 0003 protects active roots. A decided root can still have active children.
-- Check only new roots so a confirmation can insert its own additional lines.
CREATE INDEX IF NOT EXISTS holds_active_children ON holds(request_ref)
  WHERE parent_reference IS NOT NULL AND status IN ('pending', 'approved');

CREATE TRIGGER IF NOT EXISTS holds_active_child_guard BEFORE INSERT ON holds
WHEN NEW.parent_reference IS NULL AND NEW.status IN ('pending', 'approved')
  AND EXISTS (
    SELECT 1 FROM holds WHERE request_ref = NEW.request_ref
      AND parent_reference IS NOT NULL AND status IN ('pending', 'approved')
  )
BEGIN
  SELECT RAISE(ABORT, 'duplicate request: active child');
END;
