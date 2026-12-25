// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch -- Standalone Node service and loopback test use native HTTP and file APIs.
import * as NodeAssert from "node:assert/strict";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";
import { createSpaceServer } from "./server.ts";

NodeTest.test(
  "only the designated writer can replace the reader's last valid snapshot",
  async (t) => {
    const directory = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "mobile-sync-"));
    t.after(() => NodeFS.rmSync(directory, { recursive: true, force: true }));
    const file = NodePath.join(directory, "spaces.json");
    const read = NodeCrypto.randomBytes(32).toString("hex");
    const write = NodeCrypto.randomBytes(32).toString("hex");
    const origin = "https://publisher.example";
    const env = {
      SPACES_READ_TOKEN: read,
      SPACES_WRITE_TOKEN: write,
      SPACES_FILE: file,
      SPACES_ORIGINS: origin + ",t3code://app",
    };
    NodeAssert.throws(() => createSpaceServer({ ...env, SPACES_WRITE_TOKEN: read }), /distinct/);
    await using server = createSpaceServer(env).listen(0, "127.0.0.1");
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve).once("error", reject);
    });
    const address = server.address();
    NodeAssert.ok(address && typeof address !== "string");
    const url = "http://127.0.0.1:" + address.port + "/spaces";
    const auth = (token: string) => ({ Authorization: "Bearer " + token });
    const get = () => fetch(url, { headers: auth(read) });
    const put = (body: string, token = write, from = origin) =>
      fetch(url, {
        method: "PUT",
        headers: { ...auth(token), Origin: from, "Content-Type": "application/json" },
        body,
      });
    const snapshot = {
      version: 1,
      spaces: [{ id: "s1", name: "Example", projectKeys: [] }],
      hiddenRules: [],
      hiddenProjectKeys: [],
      hiddenThreadKeys: [],
      automationsSpaceEnabled: false,
      projectGrouping: "repository",
      projectGroupingOverrides: {},
    };
    const valid = JSON.stringify(snapshot);
    const preflight = await fetch(url, {
      method: "OPTIONS",
      headers: { Origin: origin, "Access-Control-Request-Method": "PUT" },
    });
    NodeAssert.equal(preflight.status, 204);
    NodeAssert.equal(preflight.headers.get("Access-Control-Allow-Origin"), origin);
    NodeAssert.match(preflight.headers.get("Access-Control-Allow-Headers") ?? "", /authorization/i);
    for (const headers of [{}, { Origin: "t3code://app" }]) {
      const response = await fetch(url, { method: "OPTIONS", headers });
      NodeAssert.equal(response.headers.get("Access-Control-Allow-Origin"), "t3code://app");
    }
    NodeAssert.equal((await fetch(url)).status, 401);
    NodeAssert.equal((await fetch(url, { headers: auth(write) })).status, 401);
    NodeAssert.equal((await put(valid, read)).status, 401);
    NodeAssert.equal((await put(valid, write, origin + ".invalid")).status, 403);
    NodeAssert.equal((await get()).status, 404);

    NodeAssert.equal((await put(valid)).status, 204);
    NodeAssert.equal(NodeFS.statSync(file).mode & 0o777, 0o600);
    NodeAssert.equal((await put("{")).status, 400);
    NodeAssert.equal((await put(JSON.stringify({ ...snapshot, version: 2 }))).status, 400);
    NodeAssert.equal((await put(valid.padEnd(1024 * 1024 + 1))).status, 413);
    NodeAssert.deepEqual(JSON.parse(NodeFS.readFileSync(file, "utf8")), snapshot);
    NodeAssert.deepEqual(await (await get()).json(), snapshot);

    const groupsUrl = url.replace("/spaces", "/groups");
    const putGroups = (outer: unknown) =>
      fetch(groupsUrl, {
        method: "PUT",
        headers: { ...auth(write), Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ version: 1, outer }),
      });
    NodeAssert.equal((await fetch(groupsUrl)).status, 401);
    NodeAssert.equal((await fetch(groupsUrl, { headers: auth(read) })).status, 404);
    NodeAssert.equal((await putGroups({ models: "tools" })).status, 204);
    NodeAssert.equal((await putGroups({ models: "tools", tools: "all" })).status, 400);
    const pinsUrl = url.replace("/spaces", "/superpins");
    const readPins = () => fetch(pinsUrl, { headers: auth(read) });
    const putPins = (document: unknown, token = write) =>
      fetch(pinsUrl, { method: "PUT", headers: auth(token), body: JSON.stringify(document) });
    const pins = { version: 1, threadKeys: ["b:thread", "a:mcp:launch:thread"] };
    NodeAssert.equal((await readPins()).status, 404);
    NodeAssert.equal((await putPins(pins, read)).status, 401);
    NodeAssert.equal((await putPins(pins)).status, 204);
    for (const invalid of [
      { ...pins, version: 2 },
      { ...pins, extra: true },
      { ...pins, threadKeys: ["unscoped"] },
      { ...pins, threadKeys: ["a:x", "a:x"] },
      { ...pins, threadKeys: Array.from({ length: 201 }, (_, i) => "a:" + i) },
    ]) {
      NodeAssert.equal((await putPins(invalid)).status, 400);
    }
    NodeAssert.deepEqual(await (await readPins()).json(), pins);
    const cleared = { version: 1, threadKeys: [] };
    NodeAssert.equal((await putPins(cleared)).status, 204);
    NodeAssert.deepEqual(await (await readPins()).json(), cleared);
    NodeAssert.deepEqual(await (await fetch(groupsUrl, { headers: auth(read) })).json(), {
      version: 1,
      outer: { models: "tools" },
    });
    NodeAssert.deepEqual(await (await get()).json(), snapshot);
  },
);
