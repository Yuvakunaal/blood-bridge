import {
  EXPIRES_SOON_DAYS,
  LOW_STOCK_UNITS,
  STALE_AFTER_MINUTES,
  formatGroup,
  stockLevel,
} from "@bb/blood-rules";
import type { StockRow } from "@bb/schemas";
import {
  Badge,
  Panel,
  RelativeTime,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  daysUntil,
  formatDate,
  formatDuration,
  useNow,
  type Status,
} from "@bb/ui";
import { Boxes } from "lucide-react";
import { useStore } from "zustand";
import { bank } from "../bank.js";

export { EXPIRES_SOON_DAYS, LOW_STOCK_UNITS };

/** The badge for a group's stock, by the shared rule in blood-rules. */
export function stockStatus(units: number): Status {
  return stockLevel(units);
}

/** The bank's stock board: one row per group, with counts, expiry, freshness and unit IDs. */
export function StockTable() {
  const rows = useStore(bank.store, (s) => s.rows);
  const version = useStore(bank.store, (s) => s.stockVersion);
  const now = useNow();
  const total = rows.reduce((sum, r) => sum + r.units, 0);
  const low = rows.filter((r) => stockStatus(r.units) !== "available").length;
  const soon = rows.filter((r) => r.earliestExpiry && daysUntil(r.earliestExpiry, now) <= 7).length;

  return (
    <Panel
      title="Red cell stock"
      icon={Boxes}
      badges={
        <Badge
          tone="neutral"
          title="Stock version: goes up each time the stock changes"
          className="num"
        >
          v{version}
        </Badge>
      }
      bodyClassName="p-0"
    >
      <dl className="flex flex-wrap gap-x-6 gap-y-1 border-b border-line px-4 py-2.5 text-sm">
        <div className="flex gap-1.5">
          <dt className="text-muted">Units in stock</dt>
          <dd className="num font-semibold">{total}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="text-muted">Groups low or out</dt>
          <dd className="num font-semibold">{low}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="text-muted">Groups expiring within 7 days</dt>
          <dd className="num font-semibold">{soon}</dd>
        </div>
      </dl>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Group</TableHead>
            <TableHead numeric>Units</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Earliest expiry</TableHead>
            <TableHead>Updated</TableHead>
            <TableHead>Unit IDs</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <StockLine key={row.group} row={row} now={now} />
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}

function StockLine({ row, now }: { row: StockRow; now: Date }) {
  const minutesOld = (now.getTime() - Date.parse(row.updatedAt)) / 60_000;
  const days = row.earliestExpiry ? daysUntil(row.earliestExpiry, now) : null;
  return (
    <TableRow>
      <TableCell mono className="text-lg font-semibold">
        {formatGroup(row.group)}
      </TableCell>
      <TableCell numeric className="font-semibold">
        {row.units}
      </TableCell>
      <TableCell>
        <StatusBadge status={stockStatus(row.units)} />
      </TableCell>
      <TableCell>
        {row.earliestExpiry ? (
          <span className="flex flex-wrap items-center gap-x-2">
            <span className="num">{formatDate(row.earliestExpiry)}</span>
            {days !== null && days <= EXPIRES_SOON_DAYS ? (
              <Badge tone="low">
                Expires in {days} {days === 1 ? "day" : "days"}
              </Badge>
            ) : (
              <span className="num text-sm text-muted">in {days} days</span>
            )}
          </span>
        ) : (
          <span className="text-muted">No units</span>
        )}
      </TableCell>
      <TableCell>
        {minutesOld > STALE_AFTER_MINUTES ? (
          <StatusBadge status="stale" label={`${formatDuration(minutesOld)} ago`} />
        ) : (
          <RelativeTime value={row.updatedAt} now={now} />
        )}
      </TableCell>
      <TableCell>
        <UnitIds ids={row.unitIds} />
      </TableCell>
    </TableRow>
  );
}

function UnitIds({ ids }: { ids: string[] }) {
  if (ids.length === 0) return <span className="text-muted">None</span>;
  const [first, ...rest] = ids;
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <span className="num text-sm">{first}</span>
      {rest.length ? (
        <Tooltip content={<span className="num">{ids.join(", ")}</span>}>
          <button
            type="button"
            className="rounded-sm px-1 text-sm text-muted underline decoration-dotted underline-offset-2 hover:text-fg"
            aria-label={`+${rest.length} more: show all ${ids.length} unit IDs`}
          >
            +{rest.length} more
          </button>
        </Tooltip>
      ) : null}
    </span>
  );
}
