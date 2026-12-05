import {contours} from "d3-contour";
import simplify from "simplify-js";

function canvasAt(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function foreground(pixels, width, height, mode, tolerance) {
  const size = width * height;
  const mask = new Uint8Array(size);
  if (mode === "alpha") {
    for (let i = 0; i < size; i++) mask[i] = Number(pixels[i * 4 + 3] >= 128);
    return mask;
  }
  // Background is estimated from the median of the four corners.
  const corners = [0, width - 1, (height - 1) * width, size - 1];
  const background = [0, 1, 2].map((channel) => {
    const values = corners.map((pixel) => pixels[pixel * 4 + channel]).sort((a, b) => a - b);
    return (values[1] + values[2]) / 2;
  });
  for (let i = 0; i < size; i++) {
    const p = i * 4;
    mask[i] = Number(pixels[p + 3] < 128 || (
      Math.abs(pixels[p] - background[0]) <= tolerance &&
      Math.abs(pixels[p + 1] - background[1]) <= tolerance &&
      Math.abs(pixels[p + 2] - background[2]) <= tolerance
    ));
  }

  // Mark removable pixels that connect to the image border.
  const queue = new Uint32Array(size);
  let end = 0;
  function visit(i) {
    if (mask[i] !== 1) return;
    mask[i] = 2;
    queue[end++] = i;
  }
  for (let x = 0; x < width; x++) {
    visit(x);
    visit((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    visit(y * width);
    visit((y + 1) * width - 1);
  }
  for (let next = 0; next < end; next++) {
    const index = queue[next];
    const x = index % width;
    if (x > 0) visit(index - 1);
    if (x < width - 1) visit(index + 1);
    if (index >= width) visit(index - width);
    if (index < size - width) visit(index + width);
  }
  for (let i = 0; i < size; i++) mask[i] = Number(mask[i] !== 2);
  return mask;
}

function area(ring) {
  let twiceArea = 0;
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1];
    const [bx, by] = ring[i];
    twiceArea += ax * by - ay * bx;
  }
  return Math.abs(twiceArea) / 2;
}

function trace(mask, width, height) {
  const [shape] = contours().size([width, height]).thresholds([0.5])(mask);
  const parts = shape.coordinates.map(([outer]) => ({outer, area: area(outer)}));
  parts.sort((a, b) => b.area - a.area);
  if (parts.length === 0 || parts[0].area < 4) {
    throw new Error("No usable sticker outline found. Try a different outline method.");
  }
  const points = parts[0].outer.map(([x, y]) => ({x, y}));
  const tolerance = Math.max(0.65, Math.max(width, height) / 1600);
  let outline = simplify(points, tolerance, true).slice(0, -1).map(({x, y}) => [x, y]);
  if (outline.length < 3 || area([...outline, outline[0]]) < 4) {
    outline = points.slice(0, -1).map(({x, y}) => [x, y]);
  }
  return {outline, discarded: (parts[1]?.area ?? 0) >= 4};
}

export async function extractArtwork(blob, mode, tolerance) {
  if (blob.size > 20 * 1024 * 1024) throw new Error("Choose a file smaller than 20 MB.");
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const png = head[0] === 137 && head[1] === 80 && head[2] === 78 && head[3] === 71;
  const jpeg = head[0] === 255 && head[1] === 216 && head[2] === 255;
  const webp = String.fromCharCode(...head.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...head.slice(8, 12)) === "WEBP";
  if (!png && !jpeg && !webp) throw new Error("Choose a PNG, JPEG, or WebP image.");
  let image;
  try {
    image = await createImageBitmap(blob);
  } catch {
    throw new Error("This image could not be opened. Try another PNG, JPEG, or WebP file.");
  }
  const ratio = Math.min(1, 1800 / Math.max(image.width, image.height));
  const width = Math.round(image.width * ratio);
  const height = Math.round(image.height * ratio);
  if (width < 3 || height < 3) {
    image.close();
    throw new Error("This image is too narrow or short to trace. Crop it to a less extreme aspect ratio.");
  }
  const source = canvasAt(width, height);
  const ctx = source.getContext("2d", {willReadFrequently: true});
  ctx.drawImage(image, 0, 0, width, height);
  image.close();
  const pixels = ctx.getImageData(0, 0, width, height).data;
  if (mode === "auto") {
    mode = pixels.some((value, i) => i % 4 === 3 && value < 128) ? "alpha" : "rectangle";
  }
  const result = mode === "rectangle"
    ? {outline: [[0, 0], [width, 0], [width, height], [0, height]], discarded: false}
    : trace(foreground(pixels, width, height, mode, tolerance), width, height);

  let left = width;
  let top = height;
  let right = 0;
  let bottom = 0;
  for (const [x, y] of result.outline) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  const stickerWidth = right - left;
  const stickerHeight = bottom - top;
  const canvas = canvasAt(Math.ceil(stickerWidth), Math.ceil(stickerHeight));
  const art = canvas.getContext("2d");
  const outline = result.outline.map(([x, y]) => [x - left, y - top]);
  art.scale(canvas.width / stickerWidth, canvas.height / stickerHeight);
  art.beginPath();
  art.moveTo(...outline[0]);
  for (const [x, y] of outline.slice(1)) art.lineTo(x, y);
  art.closePath();
  art.clip();
  art.fillStyle = "white";
  art.fillRect(0, 0, stickerWidth, stickerHeight);
  art.drawImage(source, -left, -top);
  return {outline, canvas, url: canvas.toDataURL("image/png"), mode, discarded: result.discarded};
}

function physicalSizeChunk(x, y) {
  const chunk = new Uint8Array(21);
  const data = new DataView(chunk.buffer);
  data.setUint32(0, 9);
  data.setUint32(4, 0x70485973); // pHYs
  data.setUint32(8, x);
  data.setUint32(12, y);
  data.setUint8(16, 1); // Pixels per metre.
  let crc = -1;
  for (const byte of chunk.subarray(4, 17)) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  data.setUint32(17, ~crc);
  return chunk;
}

export async function printPng(artwork, {width, height}, dpi) {
  // The transparent margin gives PNG Auto Trace a distinct edge on all sides.
  const {canvas} = artwork;
  // Some importers assume a fixed DPI even when the PNG specifies a different one.
  const pixelWidth = dpi ? Math.round(width * dpi / 25.4) : canvas.width;
  const pixelHeight = dpi ? Math.round(height * dpi / 25.4) : canvas.height;
  const pixelsPerMetreX = Math.round(dpi ? dpi / 0.0254 : pixelWidth * 1000 / width);
  const pixelsPerMetreY = Math.round(dpi ? dpi / 0.0254 : pixelHeight * 1000 / height);
  const padded = canvasAt(pixelWidth + 4, pixelHeight + 4);
  const context = padded.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(canvas, 2, 2, pixelWidth, pixelHeight);
  const blob = await new Promise((resolve) => padded.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The browser could not export this image as PNG.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const data = new DataView(bytes.buffer);
  const parts = [bytes.subarray(0, 8)];
  for (let i = 8; i < bytes.length;) {
    const type = data.getUint32(i + 4);
    const end = i + data.getUint32(i) + 12;
    if (type !== 0x70485973) parts.push(bytes.subarray(i, end));
    if (type === 0x49484452) {
      parts.push(physicalSizeChunk(pixelsPerMetreX, pixelsPerMetreY));
    }
    i = end;
  }
  return new Blob(parts, {type: "image/png"});
}
