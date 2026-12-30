import { expect, it } from "vite-plus/test";
import {
  fitThreadIcons,
  mergeThreadIcons,
  parseThreadIcons,
  MAX_PICTURES,
  MAX_ICON_ENTRIES,
  pictureBytes,
  type ThreadIcons,
} from "./threadIcons.ts";

const leaf = { choice: { kind: "emoji", emoji: "🍃", color: "green" }, at: 1, by: "a" } as const;
const cleared = { choice: null, at: 1, by: "b" } as const;
const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const withEntries = (entries: ThreadIcons["entries"]): ThreadIcons => ({ version: 1, entries });

it("merges changes per thread, keeps a reset, and resolves simultaneous writes in either direction", () => {
  const a = withEntries({ "e:one": leaf, "e:both": leaf, "e:new": { ...leaf, at: 2 } });
  const b = withEntries({ "e:two": leaf, "e:both": cleared, "e:new": cleared });
  const merged = mergeThreadIcons(a, b);
  expect(merged).toEqual(mergeThreadIcons(b, a));
  expect(merged.entries).toEqual({
    "e:one": leaf,
    "e:two": leaf,
    "e:both": cleared,
    "e:new": { ...leaf, at: 2 },
  });
  expect(mergeThreadIcons(merged, a)).toEqual(merged);
});

it("refuses a full document before losing a recent reset", () => {
  const full = withEntries({
    ...Object.fromEntries(Array.from({ length: MAX_ICON_ENTRIES }, (_, i) => ["e:" + i, leaf])),
    "e:reset": cleared,
  });
  const month = 30 * 24 * 60 * 60 * 1000;
  expect(parseThreadIcons(fitThreadIcons(full, cleared.at + month))).toBeNull();
  const trimmed = fitThreadIcons(full, cleared.at + month + 1);
  expect(trimmed.entries["e:reset"]).toBeUndefined();
  expect(parseThreadIcons(trimmed)).not.toBeNull();
});

it("rejects the entire copy for foreign images, mismatched bytes, excessive dimensions, unknown references or excessive counts", () => {
  const pic = (index: number, data = png) =>
    ({
      ...leaf,
      choice: {
        kind: "picture",
        id: "00000000-0000-0000-0000-" + String(index).padStart(12, "0"),
        data,
      },
    }) as const;
  const doc = (n: number, pictures: boolean) =>
    withEntries(
      Object.fromEntries(Array.from({ length: n }, (_, i) => ["e:" + i, pictures ? pic(i) : leaf])),
    );
  expect(parseThreadIcons(doc(MAX_ICON_ENTRIES, false))).not.toBeNull();
  expect(parseThreadIcons(doc(MAX_ICON_ENTRIES + 1, false))).toBeNull();
  expect(parseThreadIcons(doc(MAX_PICTURES, true))).not.toBeNull();
  expect(parseThreadIcons(doc(MAX_PICTURES + 1, true))).toBeNull();
  const large = atob(png.split(",")[1]!);
  const tooWide = "data:image/png;base64," + btoa(large.slice(0, 19) + "\xff" + large.slice(20));
  for (const data of [
    "",
    "https://example.org",
    "data:image/svg+xml;base64,PHN2Zy8+",
    "data:image/png;base64,PHN2Zy8+",
    png.replace("png", "webp"),
    tooWide,
    png + "a".repeat(28000),
  ])
    expect(parseThreadIcons(withEntries({ "e:keep": leaf, "e:test": pic(1, data) }))).toBeNull();
  expect(parseThreadIcons({ version: 1, entries: { bad: leaf } })).toBeNull();
  const padded = (size: number) => {
    const length = String.fromCharCode(0, 0, size >>> 8, size & 255);
    return (
      "data:image/png;base64," +
      btoa(large.slice(0, -12) + length + "IDAT" + "a".repeat(size + 4) + large.slice(-12))
    );
  };
  expect(pictureBytes(padded(20400))).toBe(20480);
  expect(pictureBytes(padded(20401))).toBeNull();
  const data = padded(20400);
  expect(
    parseThreadIcons(
      withEntries(
        Object.fromEntries(Array.from({ length: 26 }, (_, i) => ["e:" + i, pic(i, data)])),
      ),
    ),
  ).toBeNull();
});
