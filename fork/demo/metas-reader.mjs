// Custom (tkstang/metas-panels)
// Local demo only. Pass invented reader credentials and a JSON map of thread links to aliases.
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeTimersPromises from "node:timers/promises";
import * as NodeUtil from "node:util";

const commit = "c0de".repeat(10);
const started = Date.now();
const hoursAgo = (hours) => new Date(started - hours * 3600000).toISOString();
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAPwAAAB0CAMAAACWlq/gAAAAD1BMVEX3+vwZNE/U5u5CrZ/rpmM49uPtAAAAxElEQVR42u3bywqAIABFQXv8/zfXOkILN+qdsxXEWShWVLbgCjw8PDw8fBq+/G1M12Npr0uFh4eHh4ePw7vhwcPDw8PDw6+Al5TcXuseP2rd42etD/O3xlvzt9YHDw8PDw8PDw8PDx+AlwIbfc/2nknw8PDw8PDw8PDw8AF4yff54fZs75kEDw8PDw8PDw8PDx+AlwIbfc/2nknw8PDw8PDw8PDw8AF4yfP8dP/QdL3Dg4eHh4eHh4eHh4dfAy9JkqTpuwAT06n5E/F00gAAAABJRU5ErkJggg==",
  "base64",
);
const files = new Map([
  [
    "README.md",
    "# Harbor\n\n[Booking flow](designs/booking-flow.md) · [Release plan](plans/release.md)\n\n![Calendar](designs/calendar.png)",
  ],
  ["REMIT.md", "# Scope\n\nBook and release berths without losing a reservation."],
  [
    "designs/booking-flow.md",
    "# Booking flow\n\nHold the berth until payment settles. [Failure cases](../plans/payment%20retries.md) and [home](../README.md).\n\n![Calendar](calendar.png)\n\n[Outside](../../outside.md) · [Encoded escape](%2e%2e/%2e%2e/outside.md)\n\n![Remote image](https://example.invalid/remote.png)\n\n<div>Raw HTML stays inert.</div>",
  ],
  ["designs/calendar.png", png],
  ["designs/layout.html", "<h1>Available berths</h1>\n<button>Reserve</button>"],
  [
    "designs/anchor.svg",
    '<svg xmlns="http://www.w3.org/2000/svg"><circle cx="20" cy="20" r="15"/></svg>',
  ],
  [
    "plans/release.md",
    "# Release\n\n- [x] Merge retries\n- [ ] Run load test\n- [ ] Publish notes",
  ],
  [
    "plans/payment retries.md",
    "# Retry plan\n\nRetry once with the same booking ID. [Flow](../designs/booking-flow.md)",
  ],
  [
    "plans/testing/coverage.md",
    "# Staging\n\nRepeat interrupted reservations. [Checklist](../release.md)",
  ],
  ["data/berths.csv", "berth,status\nA1,held\nA2,open\n"],
  ["data/sample.json", '{"reservation": "B-842", "paid": true}'],
  ["notes.txt", "The booking window starts at noon.\n"],
  ...Array.from({ length: 40 }, (_, i) => [
    "records/booking-" + String(i + 1).padStart(2, "0") + ".md",
    "# Booking " + (i + 1) + "\n\nBerth assigned.",
  ]),
]);
const projects = [
  [
    "harbor",
    "Harbor platform",
    "area",
    "Keep berth bookings reliable.",
    [],
    ["release", "retries", "calendar"],
  ],
  [
    "release",
    "Harbor release 2.0",
    "project",
    "Ship the new booking flow without losing a booking.",
    ["harbor"],
    ["retries", "calendar", "pilot"],
  ],
  [
    "retries",
    "Payment retries",
    "project",
    "Prevent duplicate charges.",
    ["harbor", "release"],
    [],
  ],
  [
    "calendar",
    "Berth calendar",
    "project",
    "Keep availability in sync.",
    ["harbor", "release"],
    [],
  ],
  ["pilot", "Pilot bookings", "mission", "Try the flow with five berths.", ["release"], []],
];
function makeIndex(threads, closed) {
  const metas = projects.map(([id, name, kind, description, parents, children], i) => ({
    id,
    alias: id,
    name,
    kind,
    description,
    parents,
    children,
    revision: 347 - i + (closed && id === "release" ? 1 : 0),
    closed:
      id === "pilot" || (closed && id === "release") ? { at: hoursAgo(1), outcome: "met" } : null,
    lastActivityAt: hoursAgo(i + 1),
    sessions: [],
  }));
  for (const [threadLink, target] of Object.entries(threads)) {
    const alias = typeof target === "string" ? target : target?.alias;
    const role = target?.role ?? "lead";
    const meta = metas.find((item) => item.id === alias);
    if (
      !meta ||
      !/^t3-thread:\/\/v2\/[^/]+\/.+$/.test(threadLink) ||
      !["lead", "contributor"].includes(role)
    )
      throw new Error("Expected a v2 thread link mapped to a demo alias and optional role.");
    meta.sessions.push({ role, since: hoursAgo(36), threadLink });
  }
  for (const meta of metas)
    if (!meta.sessions.some((item) => item.role === "lead"))
      meta.sessions.push({
        role: "lead",
        since: hoursAgo(72),
        threadLink: meta.id === "retries" ? "t3-thread://v2/harbor-offline/payment-retries" : null,
      });
  return metas;
}

function details(meta) {
  return {
    meta,
    workspaceCommit: commit,
    checkpoint: {
      body:
        "# " +
        meta.name +
        "\n\n**Progress:**\n\nRetry path merged. Load test is next, then the release notes.\n\nSee the [booking flow](designs/booking-flow.md) and [release plan](plans/release.md).\n\n![Calendar](designs/calendar.png)",
      savedAt: hoursAgo(2),
    },
    rollup: {
      body: "# Booking health\n\nNo duplicate charges in the pilot. [Retry plan](plans/payment%20retries.md) · [Example](https://example.org/)",
      savedAt: hoursAgo(72),
      due: true,
    },
    openTasks: meta.closed
      ? []
      : [
          {
            id: "notes",
            title: "Release notes",
            status: "in-progress",
            nextAction: "Draft the user guide.",
            blocker: null,
          },
          {
            id: "load",
            title: "Load test",
            status: "open",
            nextAction: "Replay 500 bookings.",
            blocker: "Staging is offline.",
          },
          {
            id: "calendar",
            title: "Check berth updates",
            status: "open",
            nextAction: "Compare availability.",
            blocker: null,
          },
          {
            id: "metrics",
            title: "Check error rate",
            status: "open",
            nextAction: null,
            blocker: null,
          },
        ],
    proposals: meta.closed
      ? []
      : [{ id: "hold", statement: "Hold berths for ten minutes during checkout." }],
    inboxWaiting: meta.closed ? 0 : 2,
  };
}

function mime(path) {
  if (path.endsWith(".png")) return "image/png";
  if (/\.(?:md|txt|csv|json|html|svg)$/.test(path)) return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

export function demoReader({ origins, token, threads = {}, state = () => "ready" }) {
  if (!/^metas_reader_[!-~]+$/.test(token)) throw new Error("Use a demo reader token.");
  const ready = makeIndex(threads, false);
  const closed = makeIndex(threads, true);
  let active = 0;
  return async (request, response) => {
    const origin = request.headers.origin;
    response.setHeader("cache-control", "no-store");
    response.setHeader("x-content-type-options", "nosniff");
    response.setHeader("vary", "Origin");
    const send = (status, body, type = "application/json; charset=utf-8") => {
      response.writeHead(status, { "content-type": type });
      response.end(body);
    };
    const json = (value) => send(200, JSON.stringify(value));
    const fail = (status, code) =>
      send(status, JSON.stringify({ error: { code, message: code.replaceAll("_", " ") } }));
    const missing = () => fail(404, "not_found");
    if (origin !== undefined && !origins.includes(origin)) return fail(403, "origin_refused");
    if (origin || origins.includes("t3code://app"))
      response.setHeader("access-control-allow-origin", origin ?? "t3code://app");
    const [pathname, ...parts] = request.url.split("?");
    const query = parts.join("?");
    if (pathname.length > 256 || query.length > 4096 || request.url.includes("#"))
      return fail(400, "bad_request");
    const route = /^\/reader\/v1\/metas(?:\/([a-zA-Z0-9-]+)(?:\/(files|file))?)?$/.exec(pathname);
    if (!route) return missing();
    if (!["GET", "OPTIONS"].includes(request.method)) {
      response.setHeader("allow", "GET, OPTIONS");
      return fail(405, "method_not_allowed");
    }
    if (
      request.headers["transfer-encoding"] !== undefined ||
      Number(request.headers["content-length"] ?? 0) !== 0
    )
      return fail(400, "bad_request");
    if (request.method === "OPTIONS") {
      response.setHeader("access-control-allow-methods", "GET");
      response.setHeader("access-control-allow-headers", "authorization");
      response.writeHead(204);
      response.end();
      return;
    }

    let mode;
    try {
      mode = state();
    } catch {
      mode = "away";
    }
    if (mode === "refused" || request.headers.authorization !== "Bearer " + token)
      return fail(401, "token_refused");
    if (mode === "away" || active >= 4) return fail(503, "not_ready");
    active++;
    try {
      await NodeTimersPromises.setImmediate();
      const metas = mode === "closed" ? closed : ready;
      try {
        decodeURIComponent(query);
      } catch {
        return fail(400, "bad_request");
      }
      const searchParams = new URLSearchParams(query);
      if (!route[2] && searchParams.size) return fail(400, "bad_request");
      if (!route[1]) return json({ generatedAt: new Date().toISOString(), metas });
      const meta = metas.find((item) => item.id === route[1]);
      if (!meta) return missing();
      if (!route[2]) return json(details(meta));
      const sha = searchParams.get("commit");
      const dir = searchParams.get("dir");
      if (sha !== null && !/^(?:[a-f\d]{40}|[a-f\d]{64})$/.test(sha))
        return fail(400, "bad_request");
      if (sha !== null && sha !== commit) return missing();
      if (route[2] === "files") {
        if (
          (dir !== null && dir !== "records") ||
          searchParams.size !== Number(dir !== null) + Number(sha !== null)
        )
          return fail(400, "bad_request");
        const paths = [...files.keys()].sort();
        const records = paths.filter((path) => path.startsWith("records/"));
        return json({
          commit,
          files: (dir ? records : paths.filter((path) => !path.startsWith("records/"))).map(
            (path) => ({ path, size: Buffer.byteLength(files.get(path)) }),
          ),
          folded: dir ? [] : [{ path: "records", fileCount: records.length }],
        });
      }
      const path = searchParams.get("path");
      if (
        searchParams.size !== 2 ||
        !sha ||
        !path ||
        path.length > 1024 ||
        /[\\\p{Cc}]|%[a-f\d]{2}/iu.test(path) ||
        path
          .split("/")
          .some((part) => !part || part === ".." || part === "." || part.toLowerCase() === ".git")
      )
        return fail(400, "bad_request");
      if (!files.has(path)) return missing();
      const body = files.get(path);
      if (Buffer.byteLength(body) > 1024 * 1024) return fail(413, "too_large");
      send(200, body, mime(path));
    } finally {
      active--;
    }
  };
}

if (import.meta.main) {
  const { values } = NodeUtil.parseArgs({
    options: {
      port: { type: "string", default: "8023" },
      origin: { type: "string", multiple: true },
      token: { type: "string", default: "metas_reader_demo" },
      threads: { type: "string" },
      state: { type: "string", default: "ready" },
      "state-file": { type: "string" },
    },
  });
  const handler = demoReader({
    origins: values.origin ?? ["http://localhost:8022", "http://127.0.0.1:8022", "t3code://app"],
    token: values.token,
    threads: values.threads ? JSON.parse(NodeFS.readFileSync(values.threads, "utf8")) : {},
    state: () =>
      values["state-file"]
        ? NodeFS.readFileSync(values["state-file"], "utf8").trim()
        : values.state,
  });
  NodeHttp.createServer(handler).listen(Number(values.port), "127.0.0.1", () =>
    console.log("Harbor reader on loopback port " + values.port),
  );
}
