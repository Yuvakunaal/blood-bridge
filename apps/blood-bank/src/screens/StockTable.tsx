import {
  EXPIRES_SOON_DAYS,
  LOW_STOCK_UNITS,
  STALE_AFTER_MINUTES,
  formatGroup,
  stockLevel,
} from "@bb/blood-rules";
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  Panel,
  RelativeTime,
  Skeleton,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  formatDate,
  formatDuration,
  useNow,
  type Status,
} from "@bb/ui";
import { Boxes, Pencil, RefreshCw, WifiOff } from "lucide-react";
import { useState } from "react";
import { useStore } from "zustand";
import type { ApiStockRow } from "../bank/api.js";
import { weekExpiries, expiryDays } from "../agent/board-facts.js";
import { bank } from "../bank.js";
import { EditStockDialog } from "./EditStockDialog.js";

export { EXPIRES_SOON_DAYS, LOW_STOCK_UNITS };

/** The badge for a group's stock, by the shared rule in blood-rules. */
export function stockStatus(units: number): Status {
  return stockLevel(units);
}

/** A row highlights for a moment after its figures change. */
const CHANGED_MS = 2_000;

/**
 * The bank's stock board, read live from the bank's database: one row per group, with
 * counts, units held by pending holds, expiry, freshness and unit IDs. This is the staff
 * page, so every row can be edited; the change reaches Blood Bridge on its next stock read.
 */
export function StockTable() {
  const state = useStore(bank.store);
  const now = useNow(10000);
  const [editing, setEditing] = useState<ApiStockRow | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const rows = state.rows;
  const total = rows.reduce((sum, r) => sum + r.units, 0);
  const low = rows.filter((r) => stockStatus(r.units) !== "available").length;
  const soon = weekExpiries(rows, now).length;

  const refresh = async () => {
    setRefreshing(true);
    await bank.refresh();
    setRefreshing(false);
  };

  return (
    <Panel
      title="Red cell stock"
      icon={Boxes}
      busy={state.status === "loading" || refreshing}
      badges={
        state.status === "ready" ? (
          <Badge
            tone="neutral"
            title="Stock version: goes up each time the stock changes"
            className="num"
          >
            v{state.stockVersion}
          </Badge>
        ) : null
      }
      actions={
        <IconButton
          icon={RefreshCw}
          label="Read the stock again"
          onClick={() => void refresh()}
          disabled={refreshing}
        />
      }
      bodyClassName="p-0"
    >
      {state.error ? (
        <p
          role="alert"
          className="flex items-start gap-2 border-b border-line bg-urgent-bg px-4 py-2.5 text-sm text-urgent"
        >
          <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {state.error}
        </p>
      ) : null}
      {state.status === "error" ? (
        <EmptyState
          icon={WifiOff}
          title="Stock not loaded"
          description="The stock board could not be read. Nothing was changed."
          action={
            <Button icon={RefreshCw} onClick={() => void refresh()}>
              Try again
            </Button>
          }
        />
      ) : (
        <>
          <dl className="flex flex-wrap gap-x-6 gap-y-1 border-b border-line px-4 py-2.5 text-sm">
            <div className="flex gap-1.5">
              <dt className="text-muted">Units in stock</dt>
              <dd className="num font-semibold">{state.status === "loading" ? "…" : total}</dd>
            </div>
            <div className="flex gap-1.5">
              <dt className="text-muted">Groups low or out</dt>
              <dd className="num font-semibold">{state.status === "loading" ? "…" : low}</dd>
            </div>
            <div className="flex gap-1.5">
              <dt className="text-muted">Groups expiring within 7 days</dt>
              <dd className="num font-semibold">{state.status === "loading" ? "…" : soon}</dd>
            </div>
          </dl>
          <Table className="stock-board">
            <TableHeader className="max-lg:sr-only">
              <TableRow className="hover:bg-transparent">
                <TableHead>Group</TableHead>
                <TableHead numeric>Units</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Earliest expiry</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead>Unit IDs</TableHead>
                {/* relative: keeps the hidden label inside the table's scroll area on phones. */}
                <TableHead className="relative">
                  <span className="sr-only">Edit</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="max-lg:block">
              {state.status === "loading"
                ? Array.from({ length: 8 }, (_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={7}>
                        <Skeleton className="h-5 w-full" />
                      </TableCell>
                    </TableRow>
                  ))
                : rows.map((row) => {
                    const changedAt = state.changed[row.group];
                    const changed = !!changedAt && now.getTime() - changedAt < CHANGED_MS;
                    return (
                      <StockLine
                        key={`${row.group}-${changedAt ?? 0}`}
                        row={row}
                        now={now}
                        changed={changed}
                        onEdit={() => setEditing(row)}
                      />
                    );
                  })}
            </TableBody>
          </Table>
        </>
      )}
      <EditStockDialog row={editing} onClose={() => setEditing(null)} />
    </Panel>
  );
}

function StockLine({
  row,
  now,
  changed,
  onEdit,
}: {
  row: ApiStockRow;
  now: Date;
  changed: boolean;
  onEdit: () => void;
}) {
  const minutesOld = (now.getTime() - Date.parse(row.updatedAt)) / 60_000;
  const days = row.earliestExpiry ? expiryDays(row.earliestExpiry, now) : null;
  return (
    <TableRow changed={changed} className="stock-line">
      <TableCell mono className="text-lg font-semibold">
        {formatGroup(row.group)}
      </TableCell>
      <TableCell numeric>
        <span className="font-semibold">{row.units}</span>
        <span aria-hidden="true" className="font-sans text-sm text-muted lg:hidden">
          {row.units === 1 ? " unit" : " units"}
        </span>
        {row.held > 0 ? (
          <Tooltip
            content={`${row.held} of these ${row.held === 1 ? "is" : "are"} held by pending holds. Stock only goes down when staff approve.`}
          >
            <span className="num mt-0.5 block text-xs whitespace-nowrap text-info" tabIndex={0}>
              {row.held} held
            </span>
          </Tooltip>
        ) : null}
      </TableCell>
      <TableCell>
        <StatusBadge status={stockStatus(row.units)} />
      </TableCell>
      <TableCell>
        <span aria-hidden="true" className="text-xs font-medium text-muted lg:hidden">
          Expiry
        </span>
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
        <span aria-hidden="true" className="text-xs font-medium text-muted lg:hidden">
          Updated
        </span>
        {minutesOld > STALE_AFTER_MINUTES ? (
          <StatusBadge status="stale" label={`${formatDuration(minutesOld)} ago`} />
        ) : (
          <RelativeTime value={row.updatedAt} now={now} />
        )}
      </TableCell>
      <TableCell>
        <span aria-hidden="true" className="text-xs font-medium text-muted lg:hidden">
          Unit IDs
        </span>
        <UnitIds ids={row.unitIds} />
      </TableCell>
      <TableCell className="w-10 text-right">
        <IconButton icon={Pencil} label={`Edit ${formatGroup(row.group)} stock`} onClick={onEdit} />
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
