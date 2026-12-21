import type { ReactNode } from "react";
import { SampleDataNotice } from "./SampleDataNotice.js";
import { ThemeSwitch } from "./ThemeSwitch.js";

export interface TopBarProps {
  siteName: string;
  /** Who runs this site, such as the hospital or the bank's address. */
  context?: string;
  /** Extra controls, such as the guided demo button. */
  actions?: ReactNode;
}

/**
 * The top bar every page has: site name, who runs it, sample-data notice and theme. Each
 * site has one role (the hospital desk, the bank's staff page).
 */
export function TopBar({ siteName, context, actions }: TopBarProps) {
  const mark =
    document
      .querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]')
      ?.getAttribute("href") ?? "/favicon.svg";
  return (
    <header className="border-b border-line bg-surface">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="site-mark"
              style={{ maskImage: `url("${mark}")` }}
            />
            <span className="text-lg font-semibold leading-tight">{siteName}</span>
          </span>
          {context ? <span className="w-full text-sm text-muted sm:w-auto">{context}</span> : null}
        </div>
        <SampleDataNotice />
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {actions}
          <ThemeSwitch />
        </div>
      </div>
    </header>
  );
}
