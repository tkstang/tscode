# Optional Space snapshot service

Run one Node 24 process per file from a checkout with workspace dependencies installed. Never let two use the same files:
nothing guards against it when their ports differ, and they would overwrite each other's changes.
Set these environment variables privately before launching.

- `SPACES_FILE` is an absolute file path in an existing private directory outside the checkout. For `spaces.json`, the companions are `spaces.groups.json`, `spaces.superpins.json`, `spaces.nests.json`, `spaces.thread-icons.json` and `spaces.need-snoozes.json` in that directory.
- `SPACES_READ_TOKEN` and `SPACES_WRITE_TOKEN` are distinct, fixed secrets. Generate each independently with `openssl rand -hex 32` and store them securely.
- `SPACES_ORIGINS` is a comma-separated list of exact browser origins (scheme, host and optional port, no trailing slash). Include `t3code://app` for the packaged desktop app. The desktop shell can strip its Origin header, so this also allows Chromium to accept the reply in that window. By default only requests without an Origin header are accepted.
- `SPACES_PORT` defaults to 8787. The listener binds only to 127.0.0.1. Use private HTTPS for remote access and keep authorization headers out of logs.

Launch with `node fork/mobile-sync/server.ts`. Send credentials as `Authorization: Bearer <token>`.
The desktop app uses the write token for `PUT /spaces` with a complete version 1 JSON snapshot
(up to 1 MiB). Success returns 204. A changed document is replaced in one step
by a file with mode 0600. Sending the same content again leaves the file and its mode alone.
Invalid or oversized uploads return 400 or 413 and preserve the previous snapshot.
The phone uses either token for `GET /spaces` (200 JSON, or 404 before the first publish).
With the write token it can also change membership using a versioned `PUT /spaces`. The read token can never write.
`/groups` works the same way for which thread group sits inside which: `{"version":1,"outer":{"<inner>":"<outer>"}}`, and `/superpins` for
superpinned threads in order: `{"version":1,"threadKeys":["<environment>:<thread>"]}`.
`/nests` stores up to 2,000 scoped children within 1 MiB.
`{"version":1,"entries":{"a:child":{"choice":"b:parent","at":0,"by":"device"}}}`.
A choice is a scoped parent, `detached` or `cleared`. The later millisecond timestamp wins per child,
then the greater device id. A clear stays to prevent an older choice from returning.
Authenticated `GET /spaces` advertises support with `Spaces-Nests: 1`, even on 404.

`/need-snoozes` shares Space snoozes under the same version and permission rules as nests.
Authenticated `GET /spaces` advertises `Spaces-Need-Snoozes: 1` even on 404. Without it, snoozes stay local.
The version 1 document holds up to 2,000 entries within 1 MiB. See [Snooze Space](../../apps/tscode-docs/docs/maintainer/features/snooze-space.md).

`/thread-icons` uses the same permissions, versions and merge order as nests. Authenticated
`GET /spaces` advertises `Spaces-Thread-Icons: 1` even on 404. An older service leaves icons local.
Once upgraded, Edit merges them on its next refresh. Follow reads the shared copy and preserves local choices.

The version 1 document has up to 1,000 scoped entries. Each holds `at`, `by` and `choice`.
Use null to clear, or a Lucide name or emoji with a project color, or a picture with a fresh UUID
and inline `data`. Pictures are static PNG or WebP up to 192 px square and 20 KiB each.
The document allows 32 pictures and 512 KiB of decoded picture bytes in total within the 1 MiB JSON limit.

On GET a client can send `Spaces-Pictures` with comma-separated picture UUIDs it already has.
The response leaves `data` empty for those pictures. On a conditional PUT the client can omit
the same bytes using empty `data` for pictures in the version it just read. The service resolves
references before saving, rejecting a missing picture or changed bytes for the same ID.
A 412 requires a new read and merge. The disk copy and its history always contain complete pictures.

Browser preflight uses `OPTIONS /spaces` without a token.

## Optional agent tools

After updating a checkout, run `vp i --frozen-lockfile` before restarting, even with the agent
tools off. For a standalone install, rebuild the bundle instead.

Set `SPACES_AGENT_TOKEN` to a third independent secret in the same format as the other two.
Leave it unset to keep `/mcp` absent. Restart after changing a token. Only this bearer opens
`POST /mcp` (stateless Streamable HTTP), and it cannot open the app documents. No browser
Origin is accepted, even one in `SPACES_ORIGINS`. Connect to the loopback listener directly
or configure a private HTTPS proxy to forward the exact upstream Host, `127.0.0.1:<port>`
or `localhost:<port>`. Keep the bearer on the gateway.

The gateway can list and call five tools. Use them only when the user asks.

- `read_arrangement` pages through superpins, manual thread choices and group links.
- `set_superpin`, `set_thread_nest` and `set_group_nest` change one choice each.
- `undo_change` reverses a change by its receipt ID while its result still matches.

One service covers all computers. Use `environmentId:threadId` and keep any further colons
in the thread ID. Optional `params._meta["tscode.app/caller"]` labels a receipt with up to
48 ASCII letters, digits or `_.@-`. It grants no access. Never put credentials in arguments or labels.

To try discovery and a read, run this from the checkout with the agent token already in
the environment and a disposable service running locally. It prints only tool names and a count.

```sh
node --input-type=module <<'JS'
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const url = new URL("http://127.0.0.1:" + (process.env.SPACES_PORT ?? "8787") + "/mcp");
const client = new Client({ name: "example", version: "1" });
try {
  await client.connect(new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { Authorization: "Bearer " + process.env.SPACES_AGENT_TOKEN } },
  }));
  console.log((await client.listTools()).tools.map(tool => tool.name));
  const result = await client.callTool({ name: "read_arrangement", arguments: {} });
  console.log(result.structuredContent.total ?? result.structuredContent.code);
} finally {
  await client.close();
}
JS
```

Use a fresh `requestKey` per change, including undo. If the answer is lost, repeat the same call
with the same arguments. The latest 64 successful agent calls that write each document keep their
receipts in its private versions file, across restarts, with no time limit. App writes do not evict
them. Deleting or repairing the document or versions file can lose them. After eviction a key
can run again. Check the arrangement first if the outcome is uncertain. See
[Agent tools](../../apps/tscode-docs/docs/maintainer/features/agent-tools.md) for what each receipt proves.

## Without a checkout

The service and the command that puts an older copy back can each be bundled into one file, for a machine that has only Node 24.
Run this in the checkout, with a folder of your choice:

```sh
for name in server restore; do
  scripts/node_modules/.bin/esbuild "fork/mobile-sync/$name.ts" \
    --bundle --platform=node --format=esm --outfile="/path/to/folder/$name.mjs"
done
```

Then use `server.mjs` and `restore.mjs` wherever this page names the `.ts` files.

## Versions

Each document has a version of its own, so an app can make sure it doesn't overwrite a change it
hasn't seen. The app sends these headers while **Edit** is chosen in Settings › Spaces. Apps that don't know them keep working, and the JSON is the same.

| Request | Headers                                                                                                       | Answer                                                                                                                                                                                                                                                                                                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`   | none                                                                                                          | `ETag: "<version>"` and `Spaces-Versions: optional` or `required`. With the write token also `Spaces-Accepted: <mac>.<send>, …`, the last accepted send of each of the 20 Macs that sent most recently. It is there even when empty, so an app can tell that it holds the write token. A 404 has the same headers without `ETag`, and `Spaces-Accepted` is empty. |
| `PUT`   | `If-Match: "<version>"`, or `If-None-Match: *` when there is no document yet, and `Spaces-Send: <mac>.<send>` | 204 with the new `ETag`. 412 if that isn't the current version, and nothing changes. 400 without a valid `Spaces-Send`, and nothing changes.                                                                                                                                                                                                                      |
| `PUT`   | no version                                                                                                    | 204 as before, or 428 when versions are required, and nothing changes.                                                                                                                                                                                                                                                                                            |

`<mac>` and `<send>` are lowercase random UUIDs: `<mac>` stays the same for one browser profile, `<send>` is new for each send.
Take the new version from the answer to the `PUT` itself. A later `GET` can already show someone else's change.
Every accepted `PUT` makes a new version, also with the content that is already there. So after a lost answer, sending
again shuts out the first request if it is still under way. The same content takes no place among the older copies.

**Require versions** by creating an empty file `spaces.versions-required` beside `spaces.json`. Remove it to make them
optional again. It counts for every document, from the next request on, without a restart.

## Files

For `spaces.json`, and in the same way for `spaces.groups.json`, `spaces.superpins.json`, `spaces.nests.json`, `spaces.thread-icons.json` and `spaces.need-snoozes.json`:

- `spaces.json` is the document, in the same form as before versions.
- `spaces.versions.json` holds its version, a hash of the document it belongs to and the accepted sends. If it is missing,
  malformed or doesn't fit the document, the service gives the document a new version and forgets the sends. Don't edit it.
- `spaces.history/` holds the current copy and the 50 before it. The highest number is normally the current one.

**Thread nests, icons and Space snoozes have history but no restore command.** Devices would merge their newer entries back in.
Reapply the desired choices in Edit.

**To put an older copy of Spaces, groups or superpins back,** keep the service running and name the copy. The command uses the same environment variables
as the service. If they are in a private file, let Node read it, so that no token is printed or on the command line:

```sh
node --env-file=/path/to/service.env fork/mobile-sync/restore.ts /path/to/spaces.history/00000012.json
```

Each line of that file is `NAME=value`. `export` in front, quotes around the value and a comment after it are fine. Node doesn't run
the file as a shell does: `$OTHER`, `$(command)` and `~` stay as they are, and `NAME=value; export NAME` gives a wrong value.
A variable that is already set in your shell wins over the file, so unset the `SPACES_…` ones first.

It sends the copy to the service as a normal change, for the document whose folder the copy is in. The copy it replaces stays
in the history. If someone changes the document at that moment, it changes nothing and says so. Don't rename a copy over the
document yourself: that can overwrite a change without anyone noticing.

**If a document is damaged,** reads and writes with a version answer 500, and the command can't help. Only then put a good
copy over it by hand, with the service stopped, or you could overwrite a change that arrives meanwhile. The document
gets its version when the service starts again:

```sh
cp spaces.history/00000012.json spaces.json.new
mv spaces.json.new spaces.json
```

A write without a version still replaces a damaged document while versions are optional. If a document is deleted, its
version and sends are gone too.

**Never return to a service without version checks once an app edits with versions.** It would replace
a newer change. While only one publisher writes, and without versions, going back is safe.

## Updating for thread nests

Update the service first, keeping its files and required versions. Check that an authenticated
`GET /spaces` returns `Spaces-Nests: 1` before updating the Macs in either order. Without the
header, nests stay local. Choose **Edit** on both Macs to combine their existing nests. If they
disagree about a child on first import, the greater device ID wins.

You can roll back the Macs and the version-aware service in either order without choosing **Off**.
Keep the nest files. Rolling back keeps the latest local copy. It cannot restore the nests from before the update.
An older Mac build stops sharing nests. When you upgrade again, additions and moves from that build
count as edits made now because it saved no timestamps. They can replace newer choices for the same
threads on the other Mac. Missing entries are ignored because the old build trims its lists to 500.

## Test

Run `node --test fork/mobile-sync/server.test.ts` for an isolated loopback test with temporary storage.
