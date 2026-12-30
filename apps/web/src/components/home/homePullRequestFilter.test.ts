import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { SourceControlDiscoveryResult } from "@t3tools/contracts/sourceControl";
import * as Option from "effect/Option";
import { beforeEach, expect, it, vi } from "vite-plus/test";

const KEY = "tkstang:home:pull-request-filter";
const mac = "mac" as EnvironmentId;
const discovery = (...accounts: string[]) =>
  ({
    sourceControlProviders: accounts.map((account) => ({
      auth: { host: Option.some("GitHub.com"), account: Option.some(account) },
    })),
  }) as unknown as SourceControlDiscoveryResult;

/** The module as a window has it after loading. */
const openWindow = () => {
  vi.resetModules();
  return import("./homePullRequestFilter");
};
beforeEach(() => {
  const items = new Map<string, string>();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  });
  return () => vi.unstubAllGlobals();
});

it("keeps the accounts a machine has named when it can't say them again", async () => {
  const filter = await openWindow();
  filter.rememberAccounts(mac, discovery("Sam", "sam-old"));
  filter.rememberAccounts(mac, discovery("sam"));
  filter.rememberAccounts(mac, null);
  expect((await openWindow()).usePullRequestFilter.getState().accounts).toEqual([
    "github.com/sam",
    "github.com/sam-old",
  ]);
});

it("keeps what another window changed meanwhile", async () => {
  const filter = await openWindow();
  const theirs = { show: "work", moved: { "github.com/acme": true }, accounts: [] };
  // Before its storage event arrives.
  localStorage.setItem(KEY, JSON.stringify(theirs));
  filter.rememberAccounts(mac, discovery("sam"));
  expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({
    ...theirs,
    accounts: ["github.com/sam"],
  });
});

it("holds every choice of this window while storage takes no more", async () => {
  localStorage.setItem(KEY, JSON.stringify({ show: "work", moved: {}, accounts: [] }));
  const filter = await openWindow();
  vi.spyOn(localStorage, "setItem").mockImplementation(() => {
    throw new Error("Full");
  });
  filter.showPullRequests("personal");
  filter.moveOrganization("github.com/acme", true);
  expect(filter.usePullRequestFilter.getState()).toMatchObject({
    show: "personal",
    moved: { "github.com/acme": true },
  });
});

it("ignores saved values that name nothing", async () => {
  localStorage.setItem(
    KEY,
    JSON.stringify({ show: "mine", moved: { acme: true, "github.com/a": 1 }, accounts: ["", 7] }),
  );
  expect((await openWindow()).usePullRequestFilter.getState()).toMatchObject({
    show: "all",
    moved: {},
    accounts: [],
  });
});
