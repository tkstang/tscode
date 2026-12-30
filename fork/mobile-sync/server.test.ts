// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch -- Standalone Node service and loopback test use native HTTP and file APIs.
import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeModule from "node:module";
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
    const exposed = [
      "ETag",
      "Spaces-Accepted",
      "Spaces-Versions",
      "Spaces-Nests",
      "Spaces-Thread-Icons",
      "Spaces-Need-Snoozes",
    ];
    const preflight = await fetch(url, {
      method: "OPTIONS",
      headers: { Origin: origin, "Access-Control-Request-Method": "PUT" },
    });
    NodeAssert.equal(preflight.status, 204);
    NodeAssert.equal(preflight.headers.get("Access-Control-Allow-Origin"), origin);
    for (const [name, allowed] of [
      [
        "Allow-Headers",
        [
          "Authorization",
          "Content-Type",
          "If-Match",
          "If-None-Match",
          "Spaces-Send",
          "Spaces-Pictures",
        ],
      ],
      ["Expose-Headers", exposed],
    ] as const) {
      const listed = preflight.headers.get("Access-Control-" + name) ?? "";
      NodeAssert.deepEqual(new Set(listed.split(", ")), new Set(allowed));
    }
    for (const headers of [{}, { Origin: "t3code://app" }]) {
      const response = await fetch(url, { method: "OPTIONS", headers });
      NodeAssert.equal(response.headers.get("Access-Control-Allow-Origin"), "t3code://app");
    }
    NodeAssert.equal((await fetch(url)).status, 401);
    NodeAssert.equal((await fetch(url, { headers: auth(write) })).status, 404);
    NodeAssert.equal((await put(valid, read)).status, 401);
    NodeAssert.equal((await put(valid, write, origin + ".invalid")).status, 403);
    NodeAssert.equal((await get()).status, 404);

    const published = await put(valid);
    NodeAssert.equal(published.status, 204);
    const headers = { ...auth(write), Origin: origin };
    // The browser hides the version from the app unless the answer itself exposes it.
    for (const answer of [published, await fetch(url, { headers })]) {
      const listed = answer.headers.get("Access-Control-Expose-Headers") ?? "";
      NodeAssert.deepEqual(new Set(listed.split(", ")), new Set(exposed));
      NodeAssert.equal(answer.headers.get("Access-Control-Allow-Origin"), origin);
    }
    NodeAssert.equal(NodeFS.statSync(file).mode & 0o777, 0o600);
    NodeAssert.equal((await put("{")).status, 400);
    NodeAssert.equal((await put(JSON.stringify({ ...snapshot, version: 2 }))).status, 400);
    NodeAssert.equal((await put(valid.padEnd(1024 * 1024 + 1))).status, 413);
    NodeAssert.deepEqual(JSON.parse(NodeFS.readFileSync(file, "utf8")), snapshot);
    NodeAssert.deepEqual(await (await get()).json(), snapshot);

    NodeAssert.equal((await get()).headers.get("Spaces-Nests"), "1");
    NodeAssert.equal((await get()).headers.get("Spaces-Thread-Icons"), "1");
    NodeAssert.equal((await get()).headers.get("Spaces-Need-Snoozes"), "1");
    const iconsUrl = url.replace("/spaces", "/thread-icons");
    const putIcons = (entries: object, token = write, extra = {}) =>
      fetch(iconsUrl, {
        method: "PUT",
        headers: { ...auth(token), ...extra },
        body: JSON.stringify({ version: 1, entries }),
      });
    const id = NodeCrypto.randomUUID();
    const data =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const icon = { at: 1, by: "one", choice: { kind: "picture", id, data } };
    const short = { ...icon, choice: { ...icon.choice, data: "" } };
    NodeAssert.equal((await fetch(iconsUrl, { headers: auth(read) })).status, 404);
    NodeAssert.equal((await putIcons({ "a:b": icon }, read)).status, 401);
    NodeAssert.equal((await putIcons({ "a:b": short })).status, 400);
    const saved = await putIcons({ "a:b": icon });
    NodeAssert.equal(saved.status, 204);
    const cached = await fetch(iconsUrl, { headers: { ...auth(read), "Spaces-Pictures": id } });
    NodeAssert.deepEqual((await cached.json()).entries, { "a:b": short });
    const conditional = {
      "If-Match": saved.headers.get("etag")!,
      "Spaces-Send": NodeCrypto.randomUUID() + "." + NodeCrypto.randomUUID(),
    };
    const both = {
      "a:b": short,
      "a:c": { at: 2, by: "two", choice: { kind: "emoji", emoji: "🍋", color: "green" } },
    };
    NodeAssert.equal((await putIcons(both, write, conditional)).status, 204);
    NodeAssert.equal((await putIcons({}, write, conditional)).status, 412);
    NodeAssert.equal(
      (
        await putIcons({
          "a:b": { ...icon, choice: { ...icon.choice, data: "https://example.org" } },
        })
      ).status,
      400,
    );
    NodeAssert.deepEqual((await (await fetch(iconsUrl, { headers: auth(read) })).json()).entries, {
      ...both,
      "a:b": icon,
    });
    const nestsUrl = url.replace("/spaces", "/nests");
    const putNests = (document: unknown, token = write) =>
      fetch(nestsUrl, { method: "PUT", headers: auth(token), body: JSON.stringify(document) });
    const placed = { choice: "b:mcp:launch:parent", at: 0, by: "device" };
    const nests = {
      version: 1,
      entries: { "a:child": placed, "b:other": { ...placed, choice: "detached" } },
    };
    NodeAssert.equal((await fetch(nestsUrl, { headers: auth(read) })).status, 404);
    NodeAssert.equal((await putNests(nests, read)).status, 401);
    NodeAssert.equal((await putNests(nests)).status, 204);
    for (const bad of [
      { ...nests, unfolded: [] },
      { ...nests, entries: { bad: placed } },
      {
        ...nests,
        entries: Object.fromEntries(Array.from({ length: 2001 }, (_, i) => ["a:" + i, placed])),
      },
      ...[
        { choice: "bad" },
        { choice: "a:child" },
        { at: -1 },
        { at: 0.5 },
        { by: "" },
        { link: "a:x" },
      ].map((patch) => ({
        ...nests,
        entries: { "a:child": { ...placed, ...patch } },
      })),
    ])
      NodeAssert.equal((await putNests(bad)).status, 400);
    NodeAssert.deepEqual(await (await fetch(nestsUrl, { headers: auth(read) })).json(), nests);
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

const pins = (...threads: string[]) =>
  JSON.stringify({ version: 1, threadKeys: threads.map((thread) => "env:" + thread) });
const readToken = "a".repeat(64);
const writeToken = "b".repeat(64);
const macA = NodeCrypto.randomUUID();
const macB = NodeCrypto.randomUUID();
const newSend = (mac: string) => mac + "." + NodeCrypto.randomUUID();

/** Where `/superpins` lives in a temporary folder. It stands for all documents, which share the code. */
function temporaryFiles(t: NodeTest.TestContext) {
  const directory = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "mobile-sync-"));
  t.after(() => NodeFS.rmSync(directory, { recursive: true, force: true }));
  const document = NodePath.join(directory, "spaces.superpins.json");
  const history = NodePath.join(directory, "spaces.superpins.history");
  return {
    env: {
      SPACES_READ_TOKEN: readToken,
      SPACES_WRITE_TOKEN: writeToken,
      SPACES_FILE: NodePath.join(directory, "spaces.json"),
    },
    directory,
    document,
    history,
    state: NodePath.join(directory, "spaces.superpins.versions.json"),
    required: NodePath.join(directory, "spaces.versions-required"),
    copies: () =>
      NodeFS.readdirSync(history)
        .toSorted()
        .map((name) => NodeFS.readFileSync(NodePath.join(history, name), "utf8")),
    /** A change past the service, such as repairing a damaged document. */
    replaceByHand(content: string) {
      NodeFS.writeFileSync(document + ".new", content);
      NodeFS.renameSync(document + ".new", document);
    },
  };
}

function client(port: number) {
  const url = "http://127.0.0.1:" + port + "/superpins";
  return {
    url,
    async get(token = writeToken) {
      const response = await fetch(url, { headers: { Authorization: "Bearer " + token } });
      return {
        status: response.status,
        body: await response.text(),
        version: response.headers.get("ETag"),
        accepted: response.headers.get("Spaces-Accepted"),
        versions: response.headers.get("Spaces-Versions"),
      };
    },
    async put(body: string, headers: Record<string, string> = {}) {
      const response = await fetch(url, {
        method: "PUT",
        headers: { Authorization: "Bearer " + writeToken, ...headers },
        body,
      });
      return { status: response.status, version: response.headers.get("ETag") ?? "" };
    },
  };
}

async function serve(env: NodeJS.ProcessEnv) {
  const server = createSpaceServer(env).listen(0, "127.0.0.1");
  await NodeEvents.EventEmitter.once(server, "listening");
  const address = server.address();
  NodeAssert.ok(address && typeof address !== "string");
  return {
    ...client(address.port),
    server,
    port: address.port,
    [Symbol.asyncDispose]: () => server[Symbol.asyncDispose](),
  };
}

NodeTest.test("a change made on an old version is refused and changes nothing", async (t) => {
  const files = temporaryFiles(t);
  await using service = await serve(files.env);

  const none = await service.get();
  NodeAssert.deepEqual(none, {
    status: 404,
    body: "",
    version: null,
    accepted: "",
    versions: "optional",
  });
  const create = { "If-None-Match": "*", "Spaces-Send": newSend(macA) };
  const first = await service.put(pins("one"), create);
  NodeAssert.equal(first.status, 204);
  NodeAssert.match(first.version, /^"[0-9a-f-]{36}"$/);
  NodeAssert.equal((await service.put(pins("late"), create)).status, 412);

  // This upload starts on the current version. Sending the same content again must shut it out.
  const slow = NodeHttp.request(service.url, {
    method: "PUT",
    headers: {
      Authorization: "Bearer " + writeToken,
      "If-Match": first.version,
      "Spaces-Send": newSend(macA),
      Expect: "100-continue",
    },
  });
  slow.flushHeaders();
  await NodeEvents.EventEmitter.once(slow, "continue");
  const againSend = newSend(macA);
  const again = await service.put(pins("one"), {
    "If-Match": first.version,
    "Spaces-Send": againSend,
  });
  NodeAssert.equal(again.status, 204);
  slow.end(pins("slow"));
  const [slowAnswer] = await NodeEvents.EventEmitter.once(slow, "response");
  slowAnswer.resume();
  NodeAssert.equal(slowAnswer.statusCode, 412);
  const second = await service.put(pins("two"), {
    "If-Match": again.version,
    "Spaces-Send": newSend(macB),
  });
  NodeAssert.equal(second.status, 204);

  // Undone, so the content is what it was. A late request made on the first version still is refused.
  const undoSend = newSend(macB);
  const undone = await service.put(pins("one"), {
    "If-Match": second.version,
    "Spaces-Send": undoSend,
  });
  NodeAssert.equal(undone.status, 204);
  for (const stale of [first.version, again.version, "*", "", "W/" + undone.version]) {
    const headers = { "If-Match": stale, "Spaces-Send": newSend(macA) };
    NodeAssert.equal((await service.put(pins("late"), headers)).status, 412, stale);
  }
  // Read as a write without a version, this would slip past the check.
  const wrongHeader = { "If-None-Match": first.version, "Spaces-Send": newSend(macA) };
  NodeAssert.equal((await service.put(pins("late"), wrongHeader)).status, 412);
  for (const send of [{}, { "Spaces-Send": "studio.1" }]) {
    const headers = { "If-Match": undone.version, ...send };
    NodeAssert.equal((await service.put(pins("late"), headers)).status, 400);
  }

  const now = {
    status: 200,
    body: pins("one"),
    version: undone.version,
    versions: "optional",
  };
  NodeAssert.deepEqual(await service.get(), { ...now, accepted: againSend + ", " + undoSend });
  NodeAssert.deepEqual(await service.get(readToken), { ...now, accepted: null });
  NodeAssert.deepEqual(files.copies(), [pins("one"), pins("two"), pins("one")]);
});

NodeTest.test("writes without a version work until versions are required", async (t) => {
  const files = temporaryFiles(t);
  await using service = await serve(files.env);
  NodeAssert.equal((await service.put(pins("one"))).status, 204);
  const { version } = await service.put(pins("two"));

  NodeFS.writeFileSync(files.required, "");
  NodeAssert.equal((await service.put(pins("three"))).status, 428);
  const kept = await service.get();
  NodeAssert.deepEqual(
    [kept.body, kept.version, kept.versions],
    [pins("two"), version, "required"],
  );
  const headers = { "If-Match": version, "Spaces-Send": newSend(macA) };
  NodeAssert.equal((await service.put(pins("three"), headers)).status, 204);

  NodeFS.rmSync(files.required);
  NodeAssert.equal((await service.put(pins("four"))).status, 204);
  NodeAssert.equal((await service.get()).versions, "optional");
});

NodeTest.test("a document changed by something else gets a new version", async (t) => {
  const files = temporaryFiles(t);
  // As after the update from the service without versions.
  NodeFS.writeFileSync(files.document, pins("one"));
  await using service = await serve(files.env);
  const seen = new Set<string | null>();
  const expectNewVersion = async (body: string) => {
    const current = await service.get();
    NodeAssert.deepEqual([current.status, current.body, current.accepted], [200, body, ""]);
    NodeAssert.ok(!seen.has(current.version));
    seen.add(current.version);
    NodeAssert.equal((await service.get()).version, current.version);
    return current.version ?? "";
  };
  const change = async (body: string, version: string) => {
    const headers = { "If-Match": version, "Spaces-Send": newSend(macA) };
    const result = await service.put(body, headers);
    seen.add(result.version);
    return result;
  };

  const first = await expectNewVersion(pins("one"));
  const second = await change(pins("two"), first);
  NodeAssert.equal(second.status, 204);
  files.replaceByHand(pins("one"));
  NodeAssert.equal((await change(pins("late"), second.version)).status, 412);
  const putBack = await expectNewVersion(pins("one"));
  NodeAssert.equal((await change(pins("late"), first)).status, 412);
  NodeAssert.deepEqual(files.copies(), [pins("one"), pins("two"), pins("one")]);

  NodeFS.rmSync(files.state);
  NodeAssert.equal((await change(pins("late"), putBack)).status, 412);
  await expectNewVersion(pins("one"));
  const intact = NodeFS.readFileSync(files.state, "utf8");
  for (const damaged of ["", intact.slice(0, -5), "{}", intact.replace(/"version":"/, "$&\\n")]) {
    NodeFS.writeFileSync(files.state, damaged);
    await expectNewVersion(pins("one"));
  }
  // The copy was in the history already, so finding it again adds nothing.
  NodeAssert.equal(files.copies().length, 3);
});

NodeTest.test("exactly 50 older copies stay, and the same content pushes none out", async (t) => {
  const files = temporaryFiles(t);
  await using service = await serve(files.env);
  let version = "";
  for (let i = 1; i <= 53; i++) ({ version } = await service.put(pins("t" + i)));
  const expected = Array.from({ length: 51 }, (_, i) => pins("t" + (i + 3)));
  NodeAssert.deepEqual(files.copies(), expected);

  const send = newSend(macA);
  const again = await service.put(pins("t53"), { "If-Match": version, "Spaces-Send": send });
  const unversioned = await service.put(pins("t53"));
  NodeAssert.deepEqual([again.status, unversioned.status], [204, 204]);
  NodeAssert.equal(new Set([version, again.version, unversioned.version]).size, 3);
  const current = await service.get();
  NodeAssert.deepEqual([current.version, current.accepted], [unversioned.version, send]);

  // Every Mac adds to a header, and clients reject an answer whose headers get too long.
  const sends = Array.from({ length: 20 }, () => newSend(NodeCrypto.randomUUID()));
  for (const next of sends) await service.put(pins("t53"), { "Spaces-Send": next });
  NodeAssert.equal((await service.get()).accepted, sends.join(", "));
  NodeAssert.deepEqual(files.copies(), expected);
});

NodeTest.test("the bundled restore command never overwrites a change made meanwhile", async (t) => {
  const files = temporaryFiles(t);
  // As the README bundles it for a machine without a checkout. esbuild belongs to the scripts package.
  const esbuild = NodeModule.createRequire(
    NodePath.join(import.meta.dirname, "../../scripts/package.json"),
  )("esbuild") as typeof import("../../scripts/node_modules/esbuild/lib/main.js");
  const command = NodePath.join(files.directory, "restore.mjs");
  await esbuild.build({
    entryPoints: [NodePath.join(import.meta.dirname, "restore.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: command,
  });
  const restore = async (port: number) => {
    const child = NodeChildProcess.spawn(
      process.execPath,
      [command, NodePath.join(files.history, "00000001.json")],
      // Ends a command that started a server and would run on.
      { env: { ...files.env, SPACES_PORT: String(port) }, timeout: 20_000 },
    );
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const [code] = await NodeEvents.EventEmitter.once(child, "close");
    NodeAssert.ok(!output.includes(writeToken) && !output.includes("env:"), output);
    return { code, output };
  };

  let port;
  {
    await using stopped = await serve(files.env);
    port = stopped.port;
    await stopped.put(pins("one"));
  }
  // With a server of its own it would restore through that and succeed.
  const alone = await restore(port);
  NodeAssert.equal(alone.code, 1);
  NodeAssert.match(alone.output, /service can't be reached/);

  await using service = await serve(files.env);
  const { version } = await service.put(pins("two"));
  // The service gets this change after the script's read and before its write.
  let writes = 0;
  service.server.prependListener("request", (request) => {
    if (request.method === "PUT" && ++writes === 1) files.replaceByHand(pins("meanwhile"));
  });
  const refused = await restore(service.port);
  NodeAssert.equal(refused.code, 1);
  NodeAssert.match(refused.output, /someone else changed it/);
  NodeAssert.equal(writes, 1);
  const meanwhile = await service.get();
  NodeAssert.equal(meanwhile.body, pins("meanwhile"));

  NodeFS.writeFileSync(files.required, "");
  NodeAssert.equal((await restore(service.port)).code, 0);
  NodeAssert.equal(writes, 2);
  const restored = await service.get();
  NodeAssert.equal(restored.body, pins("one"));
  for (const stale of [version, meanwhile.version ?? ""]) {
    NodeAssert.notEqual(restored.version, stale);
    const headers = { "If-Match": stale, "Spaces-Send": newSend(macA) };
    NodeAssert.equal((await service.put(pins("late"), headers)).status, 412);
  }
  NodeAssert.deepEqual(files.copies(), [pins("one"), pins("two"), pins("meanwhile"), pins("one")]);
});

/** Makes the service fail to replace the files that `fails` picks, until disposed. */
function failWrites(fails: (file: string) => boolean) {
  const fs = NodeModule.createRequire(import.meta.url)("node:fs") as typeof NodeFS;
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (fails(String(to))) throw new Error("ENOSPC");
    rename(from, to);
  };
  NodeModule.syncBuiltinESMExports();
  return {
    [Symbol.dispose]() {
      fs.renameSync = rename;
      NodeModule.syncBuiltinESMExports();
    },
  };
}

NodeTest.test("a change counts once the document is replaced, and not before", async (t) => {
  const files = temporaryFiles(t);
  await using service = await serve(files.env);
  const [oldSend, newerSend] = [newSend(macA), newSend(macB)];
  const create = { "If-None-Match": "*", "Spaces-Send": oldSend };
  const old = await service.put(pins("old"), create);
  const isNew = () => NodeFS.readFileSync(files.document, "utf8") === pins("new");

  for (const step of [files.state, files.document]) {
    using _ = failWrites((file) => file === step);
    const headers = { "If-Match": old.version, "Spaces-Send": newSend(macB) };
    NodeAssert.equal((await service.put(pins("rejected"), headers)).status, 500);
    const kept = await service.get();
    NodeAssert.deepEqual(
      [kept.body, kept.version, kept.accepted],
      [pins("old"), old.version, oldSend],
    );
  }
  NodeAssert.deepEqual(files.copies(), [pins("old")]);
  // Neither rejected upload may take the place of a real copy when something else changes the document.
  files.replaceByHand(pins("restored"));
  const restored = await service.get();
  NodeAssert.deepEqual(files.copies(), [pins("old"), pins("restored")]);

  let changed;
  {
    using _ = failWrites((file) => file === files.state && isNew());
    const headers = { "If-Match": restored.version ?? "", "Spaces-Send": newerSend };
    changed = await service.put(pins("new"), headers);
    NodeAssert.equal(changed.status, 204);
    const after = await service.get();
    NodeAssert.deepEqual(
      [after.status, after.body, after.version, after.accepted],
      [200, pins("new"), changed.version, newerSend],
    );
  }
  NodeAssert.equal((await service.get()).version, changed.version);
  files.replaceByHand(pins("restored"));
  NodeAssert.notEqual((await service.get()).version, restored.version);
});

NodeTest.test("a missing or damaged copy doesn't lose the document it belongs to", async (t) => {
  const files = temporaryFiles(t);
  await using service = await serve(files.env);
  await service.put(pins("one"));
  NodeFS.rmSync(files.history, { recursive: true });
  await service.put(pins("two"));
  NodeFS.writeFileSync(NodePath.join(files.history, "00000002.json"), "{");
  await service.put(pins("three"));
  NodeAssert.deepEqual(files.copies(), [pins("one"), pins("two"), pins("three")]);
});

NodeTest.test(
  "a damaged document isn't taken in, and a deleted one loses its version",
  async (t) => {
    const files = temporaryFiles(t);
    await using service = await serve(files.env);
    const create = { "If-None-Match": "*", "Spaces-Send": newSend(macA) };
    const { version } = await service.put(pins("one"), create);
    const change = { "If-Match": version, "Spaces-Send": newSend(macA) };
    const state = NodeFS.readFileSync(files.state, "utf8");
    for (const damaged of ["{", " ".repeat(1024 * 1024) + pins("one")]) {
      files.replaceByHand(damaged);
      NodeAssert.equal((await service.get()).status, 500);
      for (const headers of [change, create]) {
        NodeAssert.equal((await service.put(pins("late"), headers)).status, 500);
      }
      NodeAssert.equal(NodeFS.readFileSync(files.document, "utf8"), damaged);
      NodeAssert.equal(NodeFS.readFileSync(files.state, "utf8"), state);
      NodeAssert.deepEqual(files.copies(), [pins("one")]);
    }
    // The installed publisher sends no version and has always been able to replace it.
    NodeAssert.equal((await service.put(pins("two"))).status, 204);

    const { version: deleted } = await service.get();
    NodeFS.rmSync(files.document);
    NodeAssert.equal((await service.get()).status, 404);
    files.replaceByHand(pins("two"));
    const back = await service.get();
    NodeAssert.deepEqual([back.body, back.accepted], [pins("two"), ""]);
    NodeAssert.notEqual(back.version, deleted);
  },
);

/** Runs the service in a process that kills itself right after its nth write. */
async function serveUntilWrite(env: NodeJS.ProcessEnv, writes: number) {
  const script = `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const rename = fs.renameSync;
    let left = ${writes};
    fs.renameSync = (...paths) => {
      rename(...paths);
      if (--left === 0) process.kill(process.pid, "SIGKILL");
    };
    syncBuiltinESMExports();
    const { createSpaceServer } = await import(${JSON.stringify(import.meta.resolve("./server.ts"))});
    const server = createSpaceServer(process.env).listen(0, "127.0.0.1", () => {
      console.log(server.address().port);
    });
  `;
  const child = NodeChildProcess.spawn(
    process.execPath,
    ["--input-type=module", "--eval", script],
    { env, stdio: ["ignore", "pipe", "inherit"] },
  );
  const exited = NodeEvents.EventEmitter.once(child, "exit");
  const [port] = await NodeEvents.EventEmitter.once(child.stdout, "data");
  return { ...client(Number(port)), child, exited };
}

/** Changes "old" to "new" with a crash after the nth write, and returns what was there before. */
async function crashDuringChange(t: NodeTest.TestContext, writes: number) {
  const files = temporaryFiles(t);
  const [oldSend, send] = [newSend(macA), newSend(macB)];
  let before = "";
  {
    await using service = await serve(files.env);
    const create = { "If-None-Match": "*", "Spaces-Send": oldSend };
    ({ version: before } = await service.put(pins("old"), create));
  }
  const crashing = await serveUntilWrite(files.env, writes);
  t.after(() => crashing.child.kill("SIGKILL"));
  const headers = { "If-Match": before, "Spaces-Send": send };
  await NodeAssert.rejects(crashing.put(pins("new"), headers));
  NodeAssert.deepEqual(await crashing.exited, [null, "SIGKILL"]);
  return { files, before, oldSend, send };
}

NodeTest.test("a crash after any write leaves the old document or the accepted one", async (t) => {
  await Promise.all(
    // The copy, the state with both entries, the document, the state with one entry.
    [false, false, true, true].map(async (accepted, index) => {
      const { files, before, oldSend, send } = await crashDuringChange(t, index + 1);
      await using service = await serve(files.env);
      const after = await service.get();
      NodeAssert.equal(after.body, pins(accepted ? "new" : "old"));
      NodeAssert.equal(after.accepted, accepted ? oldSend + ", " + send : oldSend);
      NodeAssert.equal(after.version !== before, accepted);
      const headers = { "If-Match": before, "Spaces-Send": newSend(macB) };
      const retry = await service.put(pins("other"), headers);
      NodeAssert.equal(retry.status, accepted ? 412 : 204);
      // An interrupted change that never happened takes no place among the older copies.
      NodeAssert.deepEqual(files.copies(), [pins("old"), pins(accepted ? "new" : "other")]);
    }),
  );
});

NodeTest.test("an interrupted write is finished on start, before any request", async (t) => {
  const { files, before } = await crashDuringChange(t, 3);
  await using service = await serve(files.env);
  files.replaceByHand(pins("old"));
  const restored = await service.get();
  NodeAssert.deepEqual([restored.body, restored.accepted], [pins("old"), ""]);
  NodeAssert.notEqual(restored.version, before);
});
