// custom: keep only a square of decoded pixels, never the original file (tkstang/thread-icons)
import { pictureBytes, type ThreadPicture } from "@tscode/shared/mobile-spaces/threadIcons";
import { randomUUID } from "~/lib/utils";

export interface Crop {
  readonly source: HTMLCanvasElement;
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

function canvas(width: number, height: number) {
  const result = document.createElement("canvas");
  result.width = width;
  result.height = height;
  return result;
}

export async function openPicture(file: File): Promise<Crop> {
  if (file.size > 32 * 1024 * 1024) throw new Error("Choose a picture smaller than 32 MB.");
  const header = String.fromCharCode(...new Uint8Array(await file.slice(0, 32).arrayBuffer()));
  const supported =
    header.startsWith("\x89PNG\r\n\x1a\n") ||
    header.startsWith("\xff\xd8\xff") ||
    /^GIF8[79]a/.test(header) ||
    /^RIFF.{4}WEBP/s.test(header) ||
    (/^.{4}ftyp/s.test(header) &&
      /^(?:heic|heix|hevc|hevx|mif1.{4}(?:.{4})*hei[cx])/s.test(header.slice(8)));
  if (!supported) throw new Error("Choose a PNG, JPEG, WebP, GIF or HEIC picture.");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    const source = canvas(
      Math.max(1, Math.round(bitmap.width * scale)),
      Math.max(1, Math.round(bitmap.height * scale)),
    );
    source.getContext("2d")!.drawImage(bitmap, 0, 0, source.width, source.height);
    return { source, x: source.width / 2, y: source.height / 2, zoom: 1 };
  } finally {
    bitmap.close();
  }
}

export const extent = ({ source, zoom }: Crop) => Math.min(source.width, source.height) / zoom;
export function bounded(crop: Crop): Crop {
  const half = extent(crop) / 2;
  return {
    ...crop,
    x: Math.max(half, Math.min(crop.source.width - half, crop.x)),
    y: Math.max(half, Math.min(crop.source.height - half, crop.y)),
  };
}

export function drawCrop(target: HTMLCanvasElement, crop: Crop) {
  const ctx = target.getContext("2d")!;
  const size = extent(crop);
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    crop.source,
    crop.x - size / 2,
    crop.y - size / 2,
    size,
    size,
    0,
    0,
    target.width,
    target.height,
  );
}

export function savePicture(crop: Crop): ThreadPicture | null {
  for (const size of [192, 160, 128, 96, 80, 64]) {
    const result = canvas(size, size);
    drawCrop(result, crop);
    for (const quality of [0.9, 0.76, 0.58]) {
      const data = result.toDataURL("image/webp", quality);
      if (pictureBytes(data)) return { kind: "picture", id: randomUUID(), data };
      if (data.startsWith("data:image/png;")) break;
    }
  }
  return null;
}
