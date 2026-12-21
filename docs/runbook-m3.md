# Milestone 3 rollout

Sample data. Not for clinical use.

## Step 3 · Protect active split holds

Owner only. Before pushing the Pages changes, verify each bank has migrations 0001 through 0004 as described in [the M2b runbook](runbook-m2b.md). The staged folders now also include 0005. Record a D1 recovery bookmark per bank. Do not run the reset scripts.

Apply the same additive migration to each bank from the repository root. It preserves every existing row and can be repeated.

```sh
pnpm --dir apps/blood-bank exec wrangler d1 execute northgate-blood-centre --remote --file migrations/0005_active_children.sql
pnpm --dir apps/blood-bank exec wrangler d1 execute riverside-blood-bank --remote --file migrations/0005_active_children.sql
pnpm --dir apps/blood-bank exec wrangler d1 execute hillview-blood-centre --remote --file migrations/0005_active_children.sql
```

In each D1 console, verify both definitions against the migration. Check for pre-existing overlapping confirmations with the second query. Several active lines belonging to one root are expected.

```sql
SELECT name, sql FROM sqlite_master
WHERE name IN ('holds_active_children', 'holds_active_child_guard');

SELECT request_ref FROM holds WHERE status IN ('pending', 'approved')
GROUP BY request_ref HAVING COUNT(DISTINCT COALESCE(parent_reference, reference)) > 1;
```

If a definition differs or the second query returns rows, pause rollout and review the affected history. The migration prevents new overlaps and leaves prior decisions intact. If a bank failed to migrate, correct the error and repeat for that bank. A Pages rollback can keep the guard. If the guard itself must be removed, pause writes first, drop only trigger holds_active_child_guard and index holds_active_children, and reapply the corrected migration before resuming writes.
