// custom: thread pictures are part of the versioned choice, even when the peer already has the bytes (tkstang/thread-icons)
import { ProjectIconColor, ProjectIconOverride } from "@t3tools/contracts/project";
import * as Schema from "effect/Schema";

export type ThreadPicture = {
  readonly kind: "picture";
  readonly id: string;
  readonly data: string;
};
export type ThreadIcon =
  | Extract<ProjectIconOverride, { kind: "lucide" }>
  | { readonly kind: "emoji"; readonly emoji: string; readonly color: ProjectIconColor }
  | ThreadPicture;

export interface IconEntry {
  readonly choice: ThreadIcon | null;
  readonly at: number;
  readonly by: string;
}

export interface ThreadIcons {
  readonly version: 1;
  readonly entries: Readonly<Record<string, IconEntry>>;
}

export const emptyIcons: ThreadIcons = { version: 1, entries: {} };
export const MAX_PICTURE_BYTES = 20 * 1024;
export const MAX_PICTURES = 32;
export const MAX_TOTAL_PICTURE_BYTES = 512 * 1024;
export const MAX_ICON_ENTRIES = 1000;

const validColor = Schema.is(ProjectIconColor);
const validIcon = Schema.is(ProjectIconOverride);
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function validChoice(value: unknown): value is ThreadIcon {
  if (!record(value) || Object.keys(value).length !== 3) return false;
  if (value.kind === "lucide") return validIcon(value);
  if (value.kind === "emoji") {
    const { emoji } = value;
    return (
      validColor(value.color) &&
      typeof emoji === "string" &&
      emoji.length <= 32 &&
      /^(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}[\uFE0E\uFE0F\u200D\p{Extended_Pictographic}\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*)$/u.test(
        emoji,
      )
    );
  }
  return (
    value.kind === "picture" &&
    typeof value.id === "string" &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value.id) &&
    typeof value.data === "string"
  );
}

// Only static WebP and PNG from the crop canvas. Check the dimensions before an image decoder sees it.
export function pictureBytes(data: string): number | null {
  if (data.length > 32 + Math.ceil(MAX_PICTURE_BYTES / 3) * 4) return null;
  const match = /^data:image\/(png|webp);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(data);
  if (!match) return null;
  let raw;
  try {
    raw = atob(match[2]!);
  } catch {
    return null;
  }
  if (raw.length > MAX_PICTURE_BYTES || raw.length < 30) return null;
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  const square = (w: number, h: number) => w === h && w > 0 && w <= 192;
  if (match[1] === "png") {
    if (
      !raw.startsWith("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR") ||
      !square(view.getUint32(16), view.getUint32(20))
    )
      return null;
    let pixels = false;
    for (let pos = 33; pos + 12 <= raw.length;) {
      const kind = raw.slice(pos + 4, pos + 8);
      const size = view.getUint32(pos);
      pos += size + 12;
      if (kind === "IEND") return pixels && !size && pos === raw.length ? raw.length : null;
      if (kind === "IDAT") pixels ||= size > 0;
      else if (!["iCCP", "sRGB", "gAMA", "cHRM", "pHYs", "PLTE", "tRNS"].includes(kind))
        return null;
    }
    return null;
  }
  if (
    !raw.startsWith("RIFF") ||
    view.getUint32(4, true) !== raw.length - 8 ||
    raw.slice(8, 12) !== "WEBP"
  )
    return null;
  let pixels = false;
  let pos = 12;
  while (pos + 8 <= raw.length) {
    const kind = raw.slice(pos, pos + 4);
    const size = view.getUint32(pos + 4, true);
    pos += 8;
    if (pos + size > raw.length || pixels) return null;
    if (kind === "VP8X") {
      if (
        pos !== 20 ||
        size !== 10 ||
        (view.getUint8(pos) & ~48) !== 0 ||
        !square(
          (view.getUint32(pos + 4, true) & 0xffffff) + 1,
          (view.getUint32(pos + 6, true) >>> 8) + 1,
        )
      )
        return null;
    } else if (kind === "VP8 ") {
      if (
        size < 10 ||
        raw.slice(pos + 3, pos + 6) !== "\x9d\x01\x2a" ||
        !square(view.getUint16(pos + 6, true) & 16383, view.getUint16(pos + 8, true) & 16383)
      )
        return null;
      pixels = true;
    } else if (kind === "VP8L") {
      if (size < 5 || raw[pos] !== "/") return null;
      const bits = view.getUint32(pos + 1, true);
      if (!square((bits & 16383) + 1, ((bits >>> 14) & 16383) + 1)) return null;
      pixels = true;
    } else if (kind !== "ALPH" && kind !== "ICCP") return null;
    pos += size + (size % 2);
  }
  return pixels && pos === raw.length ? raw.length : null;
}

export function picturesOf(document: ThreadIcons) {
  const pictures = new Map<string, string>();
  for (const { choice } of Object.values(document.entries))
    if (choice?.kind === "picture") pictures.set(choice.id, choice.data);
  return pictures;
}

export function omitKnownPictures(document: ThreadIcons, known: ReadonlySet<string>) {
  if (!known.size) return document;
  const entries = { ...document.entries };
  for (const [key, entry] of Object.entries(entries)) {
    const choice = entry.choice;
    if (choice?.kind === "picture" && known.has(choice.id))
      entries[key] = { ...entry, choice: { ...choice, data: "" } };
  }
  return { ...document, entries };
}

export function parseThreadIcons(
  value: unknown,
  known?: ReadonlyMap<string, string>,
): ThreadIcons | null {
  if (
    !record(value) ||
    Object.keys(value).length !== 2 ||
    value.version !== 1 ||
    !record(value.entries) ||
    Object.keys(value.entries).length > MAX_ICON_ENTRIES
  )
    return null;
  const entries: Record<string, IconEntry> = {};
  const ids = new Set<string>();
  let total = 0;
  for (const [key, entry] of Object.entries(value.entries)) {
    if (
      key !== key.trim() ||
      !/^[^:]+:.+$/s.test(key) ||
      !record(entry) ||
      Object.keys(entry).length !== 3
    )
      return null;
    const { at, by, choice } = entry;
    if (
      typeof at !== "number" ||
      !Number.isSafeInteger(at) ||
      at < 0 ||
      typeof by !== "string" ||
      !by ||
      by.length > 128 ||
      (choice !== null && !validChoice(choice))
    )
      return null;
    if (choice?.kind !== "picture") {
      entries[key] = { at, by, choice };
      continue;
    }
    if (ids.has(choice.id) || ids.size >= MAX_PICTURES) return null;
    ids.add(choice.id);
    const cached = known?.get(choice.id);
    const data = choice.data || cached;
    if (!data || (cached && data !== cached)) return null;
    const bytes = pictureBytes(data);
    if (!bytes || (total += bytes) > MAX_TOTAL_PICTURE_BYTES) return null;
    entries[key] = { at, by, choice: { ...choice, data } };
  }
  const document: ThreadIcons = { version: 1, entries };
  return new TextEncoder().encode(JSON.stringify(document)).length <= 1024 * 1024 ? document : null;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
function tieKey(choice: ThreadIcon | null) {
  return choice?.kind === "picture" ? choice.id : JSON.stringify(choice);
}
function newer(a: IconEntry, b: IconEntry) {
  return (a.at - b.at || compare(a.by, b.by) || compare(tieKey(a.choice), tieKey(b.choice))) > 0;
}

export function mergeThreadIcons(local: ThreadIcons, shared: ThreadIcons): ThreadIcons {
  const entries = { ...local.entries };
  for (const [key, entry] of Object.entries(shared.entries)) {
    const existing = entries[key];
    if (!existing || newer(entry, existing)) entries[key] = entry;
  }
  return { version: 1, entries };
}

export function fitThreadIcons(document: ThreadIcons, now: number) {
  const all = Object.entries(document.entries);
  if (all.length <= MAX_ICON_ENTRIES) return document;
  const cutoff = now - 30 * 24 * 60 * 60 * 1000;
  const cleared = all
    .filter(([, entry]) => entry.choice === null && entry.at < cutoff)
    .sort(([a, x], [b, y]) => x.at - y.at || compare(a, b));
  const entries = { ...document.entries };
  for (const [key] of cleared.slice(0, all.length - MAX_ICON_ENTRIES)) delete entries[key];
  return { version: 1 as const, entries };
}
