import { afterEach, expect, it, vi } from "vite-plus/test";

import { fetchPublishedSpaces } from "./spaceFollower.logic";

const snapshot = {
  version: 1,
  spaces: [{ id: "one", name: "One", projectKeys: [] }],
  hiddenRules: [],
  hiddenThreadKeys: [],
  hiddenProjectKeys: [],
  automationsSpaceEnabled: true,
  projectGrouping: "separate",
  projectGroupingOverrides: {},
};
const links = { version: 1, outer: { models: "tools" } };

function get(spaces: Response, groups: Response) {
  vi.stubGlobal("fetch", async (url: string) =>
    url === "https://sync.example/spaces" ? spaces : groups,
  );
  return fetchPublishedSpaces(
    { endpoint: "https://sync.example/spaces", token: "test-only" },
    new AbortController().signal,
  );
}
const missing = () => new Response(null, { status: 404 });

afterEach(() => {
  vi.unstubAllGlobals();
});

it("hands over Spaces only with readable group links, or before any were published", async () => {
  expect(await get(Response.json(snapshot), Response.json(links))).toEqual({ snapshot, links });
  expect(await get(Response.json(snapshot), missing())).toEqual({ snapshot, links: null });
  expect(await get(missing(), missing())).toBe("empty");
  expect(await get(Response.json({ ...snapshot, extra: 1 }), Response.json(links))).toBe("damaged");
  expect(await get(Response.json(snapshot), new Response("{"))).toBe("damaged");
  expect(await get(Response.json(snapshot), new Response(null, { status: 401 }))).toBe("rejected");
  expect(await get(new Response(null, { status: 500 }), Response.json(links))).toBe("unavailable");
});
