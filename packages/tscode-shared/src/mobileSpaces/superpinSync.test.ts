import { expect, it, vi } from "vite-plus/test";

import type { DocumentRequest } from "./spaceSync.ts";
import { createSuperpinSync } from "./superpinSync.ts";

const home = { endpoint: "https://spaces.example.test/spaces", token: "fixture-phone-token" };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const list = (...threadKeys: string[]) => ({ version: 1, threadKeys });

it("keeps the last good list through failures, clears it when told, and never shows another service's", async () => {
  const request = vi.fn<DocumentRequest>();
  let source: typeof home | null = home;
  let cache: string | null = null;
  const open = () =>
    createSuperpinSync({
      request,
      source: () => source,
      readCache: () => cache,
      writeCache: (value) => {
        cache = value;
      },
    });
  const sync = open();

  request.mockResolvedValueOnce(json(list("host:b", "host:a")));
  await sync.refresh();
  expect(request.mock.lastCall?.[0]).toBe("https://spaces.example.test/superpins");
  expect(sync.getKeys()).toEqual(["host:b", "host:a"]);

  request.mockRejectedValueOnce(new Error("offline"));
  await sync.refresh();
  request.mockResolvedValueOnce(json({ ...list("host:c"), extra: true }));
  await sync.refresh();
  request.mockResolvedValueOnce(json({}, 503));
  await sync.refresh();
  expect(sync.getKeys()).toEqual(["host:b", "host:a"]);

  // A new start shows the saved list before the service answers, but not at another address.
  request.mockRejectedValue(new Error("offline"));
  const restarted = open();
  await restarted.refresh();
  expect(restarted.getKeys()).toEqual(["host:b", "host:a"]);
  source = { ...home, endpoint: "https://other.example.test/spaces" };
  await restarted.refresh();
  expect(restarted.getKeys()).toEqual([]);

  source = home;
  request.mockResolvedValueOnce(json({}, 404));
  await sync.refresh();
  expect(sync.getKeys()).toEqual([]);

  request.mockResolvedValueOnce(json(list("host:a")));
  await sync.refresh();
  source = null;
  await sync.refresh();
  expect(sync.getKeys()).toEqual([]);
  expect(cache).toBeNull();
});
