# Optional Space snapshot service

Run one Node 24 process per file from a checkout with workspace dependencies installed.
Set these environment variables privately before launching.

- `SPACES_FILE` is an absolute file path in an existing private directory outside the checkout. Group links and superpins are kept beside it, in `spaces.groups.json` and `spaces.superpins.json` for `spaces.json`.
- `SPACES_READ_TOKEN` and `SPACES_WRITE_TOKEN` are distinct, fixed secrets. Generate each independently with `openssl rand -hex 32` and store them securely.
- `SPACES_ORIGINS` is a comma-separated list of exact browser origins (scheme, host and optional port, no trailing slash). Include `t3code://app` for the packaged desktop publisher. The desktop shell can strip its Origin header, so this also allows Chromium to accept the reply in that window. By default only requests without an Origin header are accepted.
- `SPACES_PORT` defaults to 8787. The listener binds only to 127.0.0.1. Use private HTTPS for remote access and keep authorization headers out of logs.

Launch with `node fork/mobile-sync/server.ts`. Send credentials as `Authorization: Bearer <token>`.
The publisher uses the write token for `PUT /spaces` with a complete version 1 JSON snapshot
(up to 1 MiB). Success returns 204 after atomic replacement with mode 0600.
Invalid or oversized uploads return 400 or 413 and preserve the previous snapshot.
The phone uses the read token for `GET /spaces` (200 JSON, or 404 before the first publish).
`/groups` works the same way for which thread group sits inside which: `{"version":1,"outer":{"<inner>":"<outer>"}}`, and `/superpins` for
superpinned threads in order: `{"version":1,"threadKeys":["<environment>:<thread>"]}`.
Browser preflight uses `OPTIONS /spaces` without a token.

Run `node --test fork/mobile-sync/server.test.ts` for an isolated loopback test with temporary storage.
