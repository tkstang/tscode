#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import -- Standalone Node service and loopback test use native HTTP and file APIs.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodePath from "node:path";
import { parseGroupLinks } from "../../packages/client-runtime/src/mobileSpaces/groupLinks.ts";
import { parseSpaceSnapshot } from "../../packages/client-runtime/src/mobileSpaces/snapshot.ts";
import { parseSuperpins } from "../../packages/client-runtime/src/mobileSpaces/superpins.ts";

const maxBytes = 1024 * 1024;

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
    NodeFS.writeFileSync(temp, data, { flag: "wx", mode: 0o600 });
    NodeFS.renameSync(temp, file);
  } finally {
    NodeFS.rmSync(temp, { force: true });
  }
}

export function createSpaceServer(env: NodeJS.ProcessEnv) {
  const { SPACES_READ_TOKEN: read, SPACES_WRITE_TOKEN: write, SPACES_FILE: file } = env;
  const token = /^[a-f0-9]{64}$/;
  if (!read || !write || read === write || !token.test(read) || !token.test(write)) {
    throw new Error(
      "Set distinct SPACES_READ_TOKEN and SPACES_WRITE_TOKEN (32 random bytes each, lowercase hex).",
    );
  }
  if (!file || !NodePath.isAbsolute(file)) throw new Error("Set an absolute SPACES_FILE path.");
  // Group links and superpins have files of their own: iPhone builds reject a snapshot with unknown fields.
  const beside = (name: string) => file.replace(/(?:\.json)?$/u, `.${name}.json`);
  const documents = new Map([
    ["/spaces", { file, parse: parseSpaceSnapshot }],
    ["/superpins", { file: beside("superpins"), parse: parseSuperpins }],
    ["/groups", { file: beside("groups"), parse: parseGroupLinks }],
  ] as const);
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

  return NodeHttp.createServer(async (req, res) => {
    const finish = (status: number, body?: Buffer) => {
      res.writeHead(status);
      res.end(body);
    };
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Origin");
    const target = documents.get(req.url as "/spaces");
    if (!target) return finish(404);
    const { file, parse } = target;
    const origin = req.headers.origin;
    if (origin !== undefined) {
      if (!origins.includes(origin)) return finish(403);
      res.setHeader("Access-Control-Allow-Origin", origin);
    } else if (origins.includes(desktop)) {
      // Desktop strips its synthetic Origin on remote requests, but Chromium still checks CORS.
      res.setHeader("Access-Control-Allow-Origin", desktop);
    }
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "GET, PUT");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      return finish(204);
    }
    if (req.method !== "GET" && req.method !== "PUT") return finish(405);
    const expected = Buffer.from("Bearer " + (req.method === "GET" ? read : write));
    const supplied = Buffer.from(req.headers.authorization ?? "");
    if (expected.length !== supplied.length || !NodeCrypto.timingSafeEqual(expected, supplied)) {
      return finish(401);
    }

    try {
      if (req.method === "GET") {
        const stat = NodeFS.statSync(file, { throwIfNoEntry: false });
        if (!stat) return finish(404);
        if (!stat.isFile() || stat.size > maxBytes) return finish(500);
        const data = validate(NodeFS.readFileSync(file), parse);
        if (!data || data.length > maxBytes) return finish(500);
        res.setHeader("Content-Type", "application/json");
        return finish(200, data);
      }

      if (Number(req.headers["content-length"]) > maxBytes) return finish(413);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > maxBytes) return finish(413);
        chunks.push(chunk);
      }
      const data = validate(Buffer.concat(chunks), parse);
      if (!data) return finish(400);
      if (data.length > maxBytes) return finish(413);
      // One process owns the files. Synchronous replacement serializes completed uploads.
      replace(file, data);
      return finish(204);
    } catch {
      return finish(500);
    }
  });
}

if (import.meta.main) {
  createSpaceServer(process.env).listen(Number(process.env.SPACES_PORT ?? 8787), "127.0.0.1");
}
