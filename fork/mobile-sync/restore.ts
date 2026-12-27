#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch, effecttsgo/global-console -- Standalone Node script beside the service.
// Puts an older copy back through the running service. Usage: node restore.ts <copy file>
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
// Never import server.ts here: bundled into one file with it, this command would start a second service.
import { beside } from "./beside.ts";

async function restore(copy: string | undefined, env: NodeJS.ProcessEnv) {
  const { SPACES_FILE: file, SPACES_WRITE_TOKEN: token, SPACES_PORT: port = "8787" } = env;
  if (!copy || !file || !token) {
    return "Name a copy file, with the service's SPACES_FILE, SPACES_WRITE_TOKEN and SPACES_PORT set.";
  }
  const folder = NodePath.dirname(NodePath.resolve(copy));
  const name = ["spaces", "groups", "superpins"].find(
    (name) => folder === beside(file, name === "spaces" ? ".history" : `.${name}.history`),
  );
  if (!name) return "That file isn't in a history folder of SPACES_FILE.";
  const url = `http://127.0.0.1:${port}/${name}`;
  let sent = false;
  try {
    const body = NodeFS.readFileSync(copy);
    const headers = { Authorization: "Bearer " + token };
    const signal = AbortSignal.timeout(15_000);
    const current = await fetch(url, { headers, signal, redirect: "error" });
    const version = current.headers.get("ETag");
    if (current.status !== 404 && !(current.ok && version)) {
      return `Nothing changed: reading the document answered ${current.status}.`;
    }
    // Only this service sends it, so the copy never goes to something else on a wrong port.
    if (!current.headers.has("Spaces-Accepted")) {
      return "Nothing changed: SPACES_PORT isn't this service, or it is too old.";
    }
    sent = true;
    const answer = await fetch(url, {
      method: "PUT",
      headers: {
        ...headers,
        ...(version ? { "If-Match": version } : { "If-None-Match": "*" }),
        "Spaces-Send": `${NodeCrypto.randomUUID()}.${NodeCrypto.randomUUID()}`,
      },
      body,
      signal,
      redirect: "error",
    });
    if (answer.status === 204) return null;
    if (answer.status === 412)
      return "Nothing changed: someone else changed it just now. Try again.";
    return `Nothing changed: sending the copy answered ${answer.status}.`;
  } catch {
    // The error itself can quote the token.
    if (sent) return "The service gave no answer, so the copy may or may not be back. Check first.";
    return "Nothing changed: the copy can't be read or the service can't be reached.";
  }
}

const problem = await restore(process.argv[2], process.env);
if (problem) process.exitCode = 1;
console.log(problem ?? "The copy is back.");
