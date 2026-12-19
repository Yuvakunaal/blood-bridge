-- Each confirmation has one primary line. Staff decide each line independently.
ALTER TABLE holds ADD COLUMN parent_reference TEXT REFERENCES holds(reference);
DROP INDEX holds_one_active_per_request;
CREATE UNIQUE INDEX holds_one_active_per_request ON holds(request_ref)
  WHERE parent_reference IS NULL AND status IN ('pending','approved');
CREATE INDEX holds_children ON holds(parent_reference);
