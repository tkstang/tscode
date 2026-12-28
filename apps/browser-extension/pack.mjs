// Turns a hosted-mode build of apps/web into an unpacked extension. fork/build-side-panel.sh runs it:
//   node apps/browser-extension/pack.mjs <web build> <output folder> <T3 version>
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const [web, outArgument, t3Version] = process.argv.slice(2);
if (!t3Version) throw new Error("usage: pack.mjs <web build> <output folder> <T3 version>");
const out = NodePath.resolve(outArgument);
const manifest = JSON.parse(
  NodeFS.readFileSync(NodePath.join(import.meta.dirname, "manifest.json"), "utf8"),
);

// The output is replaced as a whole, so it must be new, empty or a build of this extension. Only a
// build has `version_name`: the source folder, whose manifest has the same key, does not.
if (NodeFS.existsSync(out) && NodeFS.readdirSync(out).length > 0) {
  const existing = NodePath.join(out, "manifest.json");
  const found = NodeFS.existsSync(existing)
    ? JSON.parse(NodeFS.readFileSync(existing, "utf8"))
    : {};
  if (found.key !== manifest.key || !found.version_name)
    throw new Error(`${out} holds something else; choose a new or empty folder`);
}

// Browsers take up to four numbers: 0.1.19-nightly.20261226.6833 becomes 0.1.19.6833.
const numbers = /^(\d+\.\d+\.\d+)(?:-nightly\.\d+\.(\d+))?$/.exec(t3Version);
if (numbers === null) throw new Error(`unexpected T3 version ${t3Version}`);
manifest.version = [numbers[1], numbers[2]].filter(Boolean).join(".");
manifest.version_name = t3Version;

NodeFS.mkdirSync(NodePath.dirname(out), { recursive: true });
const next = NodeFS.mkdtempSync(`${out}.new-`);
try {
  NodeFS.cpSync(web, next, { recursive: true });
  // Extension pages may not run inline scripts, so each one moves to its own file, in place.
  let count = 0;
  const html = NodeFS.readFileSync(NodePath.join(next, "index.html"), "utf8")
    .replace(/<script>([\s\S]*?)<\/script>/g, (_, code) => {
      count += 1;
      NodeFS.writeFileSync(NodePath.join(next, `boot-${count}.js`), code);
      return `<script src="/boot-${count}.js"></script>`;
    })
    .replace(/\s*<link rel="manifest"[^>]*>/, "");
  if (/<script(?![^>]*\ssrc=)/.test(html) || /<[^>]+\son[a-z]+=/.test(html)) {
    throw new Error("index.html has an inline script this packer can't move");
  }
  NodeFS.writeFileSync(NodePath.join(next, "index.html"), html);
  NodeFS.writeFileSync(
    NodePath.join(next, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  NodeFS.copyFileSync(
    NodePath.join(import.meta.dirname, "background.js"),
    NodePath.join(next, "background.js"),
  );
  NodeFS.chmodSync(next, 0o755);
  // The previous build stays until the new one is in its place.
  const previous = NodeFS.existsSync(out) ? `${next}-previous` : null;
  if (previous !== null) NodeFS.renameSync(out, previous);
  try {
    NodeFS.renameSync(next, out);
  } catch (error) {
    if (previous !== null) NodeFS.renameSync(previous, out);
    throw error;
  }
  if (previous !== null) NodeFS.rmSync(previous, { recursive: true, force: true });
  console.log(`${manifest.name} ${manifest.version} in ${out}; ${count} inline scripts moved`);
} finally {
  NodeFS.rmSync(next, { recursive: true, force: true });
}
