import { describe, expect, it } from "vite-plus/test";

import {
  nameOfShow,
  type PersonalSides,
  pullRequestOrganizations,
  showsPullRequest,
} from "./homePullRequestFilter.logic";

// Made-up accounts and repositories.
const KEYS = [
  "github.com/sam/notes#1",
  "github.com/acme/relay#2",
  "github.com/acme/relay-ui#3",
  "github.com/samson/tools#4",
  "git.example.com/sam/group/app#5",
];
const sides = (moved: PersonalSides["moved"] = {}): PersonalSides => ({
  accounts: new Set(["github.com/sam"]),
  moved,
});
const shown = (show: string, moved?: PersonalSides["moved"]) =>
  KEYS.filter((key) => showsPullRequest(key, show, sides(moved))).map((key) => key.split("#")[1]);

describe("what a filter shows", () => {
  it.each([
    ["all", ["1", "2", "3", "4", "5"]],
    // The same name on another host is another account.
    ["personal", ["1"]],
    ["work", ["2", "3", "4", "5"]],
    // Never one whose name only starts the same.
    ["github.com/sam", ["1"]],
    ["github.com/acme", ["2", "3"]],
    ["github.com/acme/relay", ["2"]],
    ["git.example.com/sam/group/app", ["5"]],
    ["github.com/gone/away", []],
  ])("%s", (show, expected) => expect(shown(show)).toEqual(expected));

  it("follows an organization moved to the other side, his own account included", () => {
    const moved = { "github.com/samson": true, "github.com/sam": false };
    expect(shown("personal", moved)).toEqual(["4"]);
    expect(shown("work", moved)).toEqual(["1", "2", "3", "5"]);
  });
});

it("offers each organization with its repositories, by the names people use", () => {
  const organizations = pullRequestOrganizations(
    [...KEYS, "github.com/acme/relay#9"].map((key) => ({
      key,
      repository: key.slice(key.indexOf("/") + 1, key.indexOf("#")).replace("acme", "Acme"),
    })),
  );
  expect(
    organizations.map(({ name, count, repositories }) => [
      `${name} ${count}`,
      ...repositories.map((repository) => `${repository.name} ${repository.count}`),
    ]),
  ).toEqual([
    ["Acme 3", "relay 2", "relay-ui 1"],
    ["sam 1", "notes 1"],
    ["sam (git.example.com) 1", "group/app 1"],
    ["samson 1", "tools 1"],
  ]);
  expect(nameOfShow("github.com/acme/relay", organizations)).toBe("Acme/relay");
  expect(nameOfShow("github.com/gone/away", organizations)).toBe("gone/away");
  expect(nameOfShow("git.example.com/gone/away", organizations)).toBe(
    "gone/away (git.example.com)",
  );
});
