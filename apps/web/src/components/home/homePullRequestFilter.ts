// Custom (tkstang/pull-request-filter): the filter of Home's Pull requests page, on this device.
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { SourceControlDiscoveryResult } from "@t3tools/contracts/sourceControl";
import * as Option from "effect/Option";
import { create } from "zustand";

import { PULL_REQUEST_SIDES, type PullRequestShow } from "./homePullRequestFilter.logic";

const FILTER_KEY = "tkstang:home:pull-request-filter";

interface SavedFilter {
  readonly show: PullRequestShow;
  readonly moved: Readonly<Record<string, boolean>>;
  /**
   * Every account a machine has named. None is taken out: one he signed out of, or that a machine
   * couldn't read this time, is still his.
   */
  readonly accounts: ReadonlyArray<string>;
}

const NOTHING_SAVED: SavedFilter = { show: "all", moved: {}, accounts: [] };

const isOrganization = (value: unknown): value is string =>
  typeof value === "string" && /^[^/]+\/[^/]+$/.test(value);
const isShow = (value: unknown): value is PullRequestShow =>
  typeof value === "string" &&
  (PULL_REQUEST_SIDES.some((side) => side === value) || /^[^/]+\/[^/]/.test(value));

/** Null when nothing usable is saved, or storage is blocked. */
function readFilter(): SavedFilter | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(FILTER_KEY) ?? "null");
    if (typeof saved !== "object" || saved === null) return null;
    const { show, moved, accounts } = saved as Record<string, unknown>;
    return {
      show: isShow(show) ? show : "all",
      moved: Object.fromEntries(
        Object.entries(moved ?? {}).filter(
          (entry): entry is [string, boolean] =>
            isOrganization(entry[0]) && typeof entry[1] === "boolean",
        ),
      ),
      accounts: Array.isArray(accounts) ? accounts.filter(isOrganization) : [],
    };
  } catch {
    return null;
  }
}

export const usePullRequestFilter = create<
  SavedFilter & {
    /** Machines that said since this window opened which accounts they have, or couldn't. */
    readonly asked: ReadonlySet<EnvironmentId>;
  }
>(() => ({
  ...((typeof window === "undefined" ? null : readFilter()) ?? NOTHING_SAVED),
  asked: new Set(),
}));

// Set while storage refuses writes: what it holds is then older than this window's choice.
let unsaved = false;

/** On top of what is saved now, so another window's change that hasn't reached this one stays. */
function save(change: (filter: SavedFilter) => Partial<SavedFilter>): void {
  const { show, moved, accounts } = usePullRequestFilter.getState();
  const current = (unsaved ? null : readFilter()) ?? { show, moved, accounts };
  const next = { ...current, ...change(current) };
  try {
    localStorage.setItem(FILTER_KEY, JSON.stringify(next));
    unsaved = false;
  } catch {
    // The choice still holds until a reload.
    unsaved = true;
  }
  usePullRequestFilter.setState(next);
}

if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.key === FILTER_KEY || event.key === null)
      usePullRequestFilter.setState(readFilter() ?? NOTHING_SAVED);
  });

export const showPullRequests = (show: PullRequestShow): void => save(() => ({ show }));

/** Puts an organization on a side. On the side it has by itself, nothing needs remembering. */
export const moveOrganization = (organization: string, personal: boolean): void =>
  save(({ moved: { [organization]: _before, ...moved }, accounts }) => ({
    moved:
      accounts.includes(organization) === personal ? moved : { ...moved, [organization]: personal },
  }));

/** Remembers the accounts a machine names, an expired login's included. */
export function rememberAccounts(
  environmentId: EnvironmentId,
  discovery: SourceControlDiscoveryResult | null,
): void {
  const { asked, accounts } = usePullRequestFilter.getState();
  if (!asked.has(environmentId))
    usePullRequestFilter.setState({ asked: new Set([...asked, environmentId]) });
  const named = (discovery?.sourceControlProviders ?? []).flatMap(({ auth }) => {
    const host = Option.getOrNull(auth.host);
    const account = Option.getOrNull(auth.account);
    return [
      ...(auth.accounts ?? []),
      // An older server names only the active one.
      ...(host === null || account === null ? [] : [{ host, account }]),
    ].map((entry) => `${entry.host}/${entry.account}`.toLowerCase());
  });
  if (named.every((name) => accounts.includes(name))) return;
  save((filter) => ({ accounts: [...new Set([...filter.accounts, ...named])] }));
}
