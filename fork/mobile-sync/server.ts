#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import -- Standalone Node service and loopback test use native HTTP and file APIs.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodePath from "node:path";
import { parseNeedSnoozes } from "../../packages/tscode-shared/src/mobileSpaces/needSnoozes.ts";
import { parseGroupLinks } from "../../packages/tscode-shared/src/mobileSpaces/groupLinks.ts";
import { parseSpaceSnapshot } from "../../packages/tscode-shared/src/mobileSpaces/snapshot.ts";
import { parseSuperpins } from "../../packages/tscode-shared/src/mobileSpaces/superpins.ts";
import { parseThreadNests } from "../../packages/tscode-shared/src/mobileSpaces/threadNests.ts";
import {
  parseThreadIcons,
  picturesOf,
  omitKnownPictures,
  type ThreadIcons,
} from "../../packages/tscode-shared/src/mobileSpaces/threadIcons.ts";
import { agentHttp } from "./agentHttp.ts";
import type { AgentRecord } from "./arrangement.ts";
import { beside } from "./beside.ts";

const maxBytes = 1024 * 1024;
const olderCopies = 50;
const listedMacs = 20;
const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const versionShape = new RegExp(`^${uuid}$`);
const sendShape = new RegExp(`^${uuid}\\.${uuid}$`);

function validate(bytes: Buffer, parse: (value: unknown) => object | null) {
  try {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const document = parse(value);
    return document === null ? null : Buffer.from(JSON.stringify(document));
  } catch {
    return null;
  }
}

function replace(file: string, data: Buffer) {
  const temp = file + "." + NodeCrypto.randomUUID();
  try {
    NodeFS.writeFileSync(temp, data, { flag: "wx", mode: 0o600, flush: true });
    NodeFS.renameSync(temp, file);
  } catch (error) {
    NodeFS.rmSync(temp, { force: true });
    throw error;
  }
}

interface Entry {
  readonly version: string;
  /** Hash of the document this entry belongs to. */
  readonly hash: string;
  /** Number of its copy in the history folder. */
  readonly copy: number;
  /** The last accepted `<mac>.<send>` of each Mac, the most recent last. */
  readonly sends: readonly string[];
  readonly agentRecords?: readonly AgentRecord[];
}

function isEntry(value: unknown): value is Entry {
  if (!value || typeof value !== "object") return false;
  const { version, hash, copy, sends } = value as Partial<Record<keyof Entry, unknown>>;
  return (
    typeof version === "string" &&
    versionShape.test(version) &&
    typeof hash === "string" &&
    Number.isSafeInteger(copy) &&
    Array.isArray(sends) &&
    sends.every((send) => typeof send === "string" && sendShape.test(send))
  );
}

interface Current {
  readonly data: Buffer;
  /** The document as readers get it. */
  readonly body: Buffer;
  readonly entry: Entry;
}

/**
 * A document, its version and its older copies. During a write the state file holds the new entry and
 * the current one, and the one whose hash fits the document counts. So a crash at any point leaves
 * either the old document with its version or the new one with its version and send.
 */
function versionedDocument(file: string, parse: (value: unknown) => object | null) {
  const stateFile = beside(file, ".versions.json");
  const history = beside(file, ".history");
  const copyFile = (copy: number) =>
    NodePath.join(history, String(copy).padStart(8, "0") + ".json");
  const hashOf = (data: Buffer) => NodeCrypto.createHash("sha256").update(data).digest("hex");
  const saveState = (entries: readonly Entry[]) =>
    replace(stateFile, Buffer.from(JSON.stringify(entries)));

  /** Empty when missing or malformed. A file that can't be read is an error, not a missing one. */
  function readState(): readonly Entry[] {
    if (!NodeFS.statSync(stateFile, { throwIfNoEntry: false })) return [];
    const text = NodeFS.readFileSync(stateFile, "utf8");
    try {
      const value: unknown = JSON.parse(text);
      return Array.isArray(value) && value.every(isEntry) ? value : [];
    } catch {
      return [];
    }
  }

  const copies = () =>
    NodeFS.readdirSync(history)
      .filter((name) => /^\d{8}\.json$/.test(name))
      .map((name) => Number.parseInt(name, 10))
      .toSorted((a, b) => a - b);

  function hasCopy(copy: number, data: Buffer) {
    try {
      return NodeFS.readFileSync(copyFile(copy)).equals(data);
    } catch {
      return false;
    }
  }

  /** Numbered after the copies the state knows, so it replaces one that a failed attempt left there. */
  function saveCopy(data: Buffer, entries: readonly Entry[]) {
    NodeFS.mkdirSync(history, { recursive: true, mode: 0o700 });
    let last = Math.max(0, ...entries.map((entry) => entry.copy));
    if (last === 0) {
      last = copies().at(-1) ?? 0;
      if (hasCopy(last, data)) return last;
    }
    replace(copyFile(last + 1), data);
    return last + 1;
  }

  /**
   * The document is saved already, so a failure here changes no answer. The next request tidies the
   * state again, and the next change removes the oldest copies.
   */
  function tidy(current: Entry, entries: readonly Entry[]) {
    try {
      // The newer entry never became the document. Its copy must not count as an older one.
      if (entries.some((entry) => entry.copy > current.copy)) {
        for (const copy of copies()) if (copy > current.copy) NodeFS.rmSync(copyFile(copy));
      }
      if (entries.length > 1) saveState([current]);
      for (const copy of copies().slice(0, -(olderCopies + 1))) NodeFS.rmSync(copyFile(copy));
    } catch {}
  }

  return {
    validate(value: unknown) {
      const document = parse(value);
      if (!document) return null;
      const data = Buffer.from(JSON.stringify(document));
      return data.length <= maxBytes ? data : null;
    },
    /** `null` without a document. One that something else changed gets a new version here. */
    read(): Current | "damaged" | null {
      const stat = NodeFS.statSync(file, { throwIfNoEntry: false });
      if (!stat) {
        // The same content put back later is a new change, so its old version must not count again.
        NodeFS.rmSync(stateFile, { force: true });
        return null;
      }
      if (stat.size > maxBytes) return "damaged";
      const data = NodeFS.readFileSync(file);
      const body = validate(data, parse);
      if (!body || body.length > maxBytes) return "damaged";
      const hash = hashOf(data);
      const entries = readState();
      const known = entries.find((entry) => entry.hash === hash);
      if (known) {
        if (entries.length > 1) tidy(known, entries);
        return { data, body, entry: known };
      }
      const copy = saveCopy(data, entries);
      const entry = { version: NodeCrypto.randomUUID(), hash, copy, sends: [] };
      saveState([entry]);
      tidy(entry, [entry]);
      return { data, body, entry };
    },
    write(
      data: Buffer,
      current: Current | null,
      send: string | undefined,
      agentRecords = current?.entry.agentRecords,
    ): Entry {
      const hash = hashOf(data);
      const mac = send?.split(".")[0];
      const sends = (current?.entry.sends ?? []).filter((other) => other.split(".")[0] !== mac);
      if (send) sends.push(send);
      const changed = {
        ...(agentRecords ? { agentRecords } : {}),
        version: NodeCrypto.randomUUID(),
        hash,
        sends: sends.slice(-listedMacs),
      };
      if (current?.entry.hash === hash) {
        // A new version all the same: sending again must shut out an earlier request still under way.
        const entry = { ...current.entry, ...changed };
        saveState([entry]);
        return entry;
      }
      const older = current ? [current.entry] : [];
      const entry = { ...changed, copy: saveCopy(data, older) };
      if (current && !hasCopy(current.entry.copy, current.data)) {
        replace(copyFile(current.entry.copy), current.data);
      }
      saveState([entry, ...older]);
      // From here on the change is made, whatever happens to the rest.
      replace(file, data);
      tidy(entry, [entry, ...older]);
      return entry;
    },
  };
}

export type VersionedDocument = ReturnType<typeof versionedDocument>;

export function createSpaceServer(env: NodeJS.ProcessEnv) {
  const { SPACES_READ_TOKEN: read, SPACES_WRITE_TOKEN: write, SPACES_FILE: file } = env;
  const token = /^[a-f0-9]{64}$/;
  if (!read || !write || read === write || !token.test(read) || !token.test(write)) {
    throw new Error(
      "Set distinct SPACES_READ_TOKEN and SPACES_WRITE_TOKEN (32 random bytes each, lowercase hex).",
    );
  }
  const agent = env.SPACES_AGENT_TOKEN;
  if (agent !== undefined && (!token.test(agent) || agent === read || agent === write)) {
    throw new Error("Set a distinct SPACES_AGENT_TOKEN (32 random bytes, lowercase hex).");
  }
  if (!file || !NodePath.isAbsolute(file)) throw new Error("Set an absolute SPACES_FILE path.");
  // Companions have files of their own: iPhone builds reject a snapshot with unknown fields.
  const open = (file: string, parse: (value: unknown) => object | null) => ({
    document: versionedDocument(file, parse),
    parse,
  });
  const groups = open(beside(file, ".groups.json"), parseGroupLinks);
  const superpins = open(beside(file, ".superpins.json"), parseSuperpins);
  const nests = open(beside(file, ".nests.json"), parseThreadNests);
  const agents = agent
    ? agentHttp({ groups: groups.document, superpins: superpins.document, nests: nests.document }, [
        read,
        write,
        agent,
      ])
    : undefined;
  const documents = new Map([
    ["/spaces", open(file, parseSpaceSnapshot)],
    ["/superpins", superpins],
    ["/need-snoozes", open(beside(file, ".need-snoozes.json"), parseNeedSnoozes)],
    ["/thread-icons", open(beside(file, ".thread-icons.json"), parseThreadIcons)],
    ["/nests", nests],
    ["/groups", groups],
  ]);
  const requireFile = beside(file, ".versions-required");
  /** Throws if it can't tell, so a failing disk never makes versions optional. */
  const versionsRequired = () =>
    NodeFS.lstatSync(requireFile, { throwIfNoEntry: false }) !== undefined;
  const origins = (env.SPACES_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const desktop = "t3code://app";
  for (const origin of origins) {
    if (origin === desktop) continue;
    const url = URL.parse(origin);
    if (!url || !["http:", "https:"].includes(url.protocol) || url.origin !== origin) {
      throw new Error("SPACES_ORIGINS requires exact HTTP(S) origins or t3code://app.");
    }
  }

  const server = NodeHttp.createServer(async (req, res) => {
    const finish = (status: number, body?: Buffer) => {
      res.writeHead(status);
      res.end(body);
    };
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Origin");
    const supplied = Buffer.from(req.headers.authorization ?? "");
    const holds = (token: string) => {
      const expected = Buffer.from("Bearer " + token);
      return expected.length === supplied.length && NodeCrypto.timingSafeEqual(expected, supplied);
    };
    if (agents && agent && req.url === "/mcp") return agents(req, res, () => holds(agent));
    const target = documents.get(req.url ?? "");
    if (!target) return finish(404);
    const { document, parse } = target;
    const origin = req.headers.origin;
    if (origin !== undefined) {
      if (!origins.includes(origin)) return finish(403);
      res.setHeader("Access-Control-Allow-Origin", origin);
    } else if (origins.includes(desktop)) {
      // Desktop strips its synthetic Origin on remote requests, but Chromium still checks CORS.
      res.setHeader("Access-Control-Allow-Origin", desktop);
    }
    res.setHeader(
      "Access-Control-Expose-Headers",
      "ETag, Spaces-Accepted, Spaces-Versions, Spaces-Nests, Spaces-Thread-Icons, Spaces-Need-Snoozes",
    );
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "GET, PUT");
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Authorization, Content-Type, If-Match, If-None-Match, Spaces-Send, Spaces-Pictures",
      );
      return finish(204);
    }
    if (req.method !== "GET" && req.method !== "PUT") return finish(405);
    const writer = holds(write);
    if (!writer && !(req.method === "GET" && holds(read))) return finish(401);

    try {
      if (req.method === "GET") {
        if (req.url === "/spaces") {
          res.setHeader("Spaces-Nests", "1");
          res.setHeader("Spaces-Thread-Icons", "1");
          res.setHeader("Spaces-Need-Snoozes", "1");
        }
        res.setHeader("Spaces-Versions", versionsRequired() ? "required" : "optional");
        const current = document.read();
        if (current === "damaged") return finish(500);
        // Sent even when empty: it is how an app can tell that it holds the write token.
        if (writer) res.setHeader("Spaces-Accepted", current?.entry.sends.join(", ") ?? "");
        if (!current) return finish(404);
        res.setHeader("ETag", `"${current.entry.version}"`);
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/thread-icons" && req.headers["spaces-pictures"]) {
          const known = new Set(String(req.headers["spaces-pictures"]).split(","));
          const icons: ThreadIcons = JSON.parse(current.body.toString());
          return finish(200, Buffer.from(JSON.stringify(omitKnownPictures(icons, known))));
        }
        return finish(200, current.body);
      }

      if (Number(req.headers["content-length"]) > maxBytes) return finish(413);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > maxBytes) return finish(413);
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      const icons = req.url === "/thread-icons";
      const validated = icons ? null : validate(bytes, parse);
      if (!icons && !validated) return finish(400);
      if (validated && validated.length > maxBytes) return finish(413);

      const { "if-match": match, "if-none-match": noneMatch } = req.headers;
      const versioned = match !== undefined || noneMatch !== undefined;
      const send = req.headers["spaces-send"]?.toString();
      if (send === undefined ? versioned : !sendShape.test(send)) return finish(400);
      if (!versioned && versionsRequired()) return finish(428);
      // One process owns the files. From here on nothing waits, so no other upload can come between.
      const found = document.read();
      if (found === "damaged" && versioned) return finish(500);
      // A write without a version replaces a damaged document, as it did before versions.
      const current = found === "damaged" ? null : found;
      if (match !== undefined && match !== (current && `"${current.entry.version}"`)) {
        return finish(412);
      }
      if (noneMatch !== undefined && (noneMatch !== "*" || current)) return finish(412);
      // A picture reference is only meaningful against the version we just checked.
      const data =
        validated ??
        validate(
          bytes,
          current
            ? (value) => parseThreadIcons(value, picturesOf(JSON.parse(current.body.toString())))
            : parse,
        );
      if (!data) return finish(400);
      if (data.length > maxBytes) return finish(413);
      const { version } = document.write(data, current, send);
      res.setHeader("ETag", `"${version}"`);
      return finish(204);
    } catch {
      return finish(500);
    }
  });
  // Finish an interrupted write now: a copy put back on top of it would look like the one before it.
  // Only once the port is ours, so a second start by mistake doesn't touch the files.
  server.once("listening", () => {
    for (const { document } of documents.values()) {
      try {
        document.read();
      } catch {
        // Requests for this document try again and answer 500 until it works.
      }
    }
  });
  return server;
}

if (import.meta.main) {
  createSpaceServer(process.env).listen(Number(process.env.SPACES_PORT ?? 8787), "127.0.0.1");
}
