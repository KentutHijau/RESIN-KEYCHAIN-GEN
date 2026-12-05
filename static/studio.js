import {extractArtwork, printPng, stickerImage} from "./artwork.js";
import {backingFile, design, designSticker} from "./geometry.js";

const byId = (id) => document.getElementById(id);
const svg = byId("preview");
const handle = byId("loop-handle");
const mode = byId("mode");
const loop = byId("loop");
const resinRim = byId("resin-rim");
const position = byId("position");
const format = byId("format");
const upload = byId("upload");
const zone = byId("upload-zone");
const status = byId("status");
const backingButton = byId("download-backing");
const stickerButton = byId("download-sticker");
const dimensions = ["width", "thickness", "border", "sticker-border", "hole", "wall", "rim-height", "rim-width", "rim-clearance"];
const formatMm = new Intl.NumberFormat(undefined, {maximumFractionDigits: 1});

let source;
let artwork;
let stickerCache;
let ready;
let view = "assembly";
let customTarget;
let artworkRequest;
let imageTimer;
let designTimer;
let drag;
let exporting = false;

function refreshExports() {
  stickerButton.disabled = backingButton.disabled = !ready || exporting;
}

function clearDesign() {
  clearTimeout(designTimer);
  ready = undefined;
  refreshExports();
}

function markEmpty(message) {
  svg.setAttribute("hidden", "");
  byId("empty-label").textContent = message;
  byId("empty").hidden = false;
  byId("drag-hint").hidden = true;
  byId("sticker-size").textContent = byId("backing-size").textContent = "—";
}

function scheduleArtwork(newSource) {
  if (newSource) {
    source = newSource;
    byId("file-label").textContent = "Replace image";
    byId("file-hint").textContent = source.name;
    position.value = "top";
    customTarget = undefined;
    mode.value = "auto";
  }
  byId("tolerance-row").hidden = mode.value !== "background";
  if (!source) return;

  artworkRequest?.abort();
  clearTimeout(imageTimer);
  clearDesign();
  artwork = undefined;
  status.textContent = "";
  byId("outline-note").textContent = "";
  markEmpty("Preparing the outline…");
  imageTimer = setTimeout(loadArtwork, newSource ? 0 : 160);
}

async function loadArtwork() {
  const controller = new AbortController();
  artworkRequest = controller;
  try {
    const result = await extractArtwork(source.blob, mode.value, byId("tolerance").valueAsNumber);
    if (controller.signal.aborted) return;
    artwork = result;
    const note = {
      alpha: "Using the visible outline of the image.",
      rectangle: "Using the full image. Choose Remove solid background for a shaped cut.",
      background: "Removing the background from the edges inward.",
    }[result.mode];
    byId("outline-note").textContent = result.outlines.length > 1 ? "Joining separated artwork into one sticker." : note;
    scheduleDesign(0);
  } catch (error) {
    if (controller.signal.aborted) return;
    markEmpty("No outline to preview.");
    status.textContent = error.message;
  }
}

function getSettings() {
  const settings = {loop: loop.checked, color: byId("sticker-color").value};
  for (const name of dimensions) {
    const input = byId(name);
    const value = input.valueAsNumber;
    if (input.matches(":disabled")) {
      settings[name] = Number(input.defaultValue);
    } else {
      if (!Number.isFinite(value) || input.validity.rangeUnderflow || input.validity.rangeOverflow) {
        throw new Error(`${input.labels[0].textContent} must be between ${input.min} and ${input.max} mm.`);
      }
      settings[name] = value;
    }
  }
  if (resinRim.checked) {
    settings.rim = {
      height: settings["rim-height"],
      width: settings["rim-width"],
      clearance: settings["rim-clearance"],
    };
  }
  return settings;
}

function scheduleDesign(delay = 65) {
  clearDesign();
  if (!artwork) return;
  status.textContent = "";
  designTimer = setTimeout(updateDesign, delay);
}

function updateDesign() {
  try {
    const settings = getSettings();
    const width = settings.width;
    const border = settings["sticker-border"];
    if (stickerCache?.artwork !== artwork || stickerCache.width !== width || stickerCache.border !== border) {
      stickerCache = {artwork, width, border, sticker: designSticker(artwork, width, border)};
    }
    const {sticker} = stickerCache;
    if (settings.loop) {
      const targets = {
        top: [0.5, -1], right: [2, 0.5], bottom: [0.5, 2], left: [-1, 0.5], custom: customTarget,
      };
      const [x, y] = targets[position.value];
      settings.target = {x: x * sticker.width, y: y * sticker.height};
    }
    const result = design(sticker, settings);
    ready = {result, settings, artwork, name: source.name};
    render(result);
    refreshExports();
  } catch (error) {
    status.textContent = error.message;
    if (svg.hasAttribute("hidden")) markEmpty("Adjust the settings to preview your design.");
  }
}

function updateView() {
  svg.dataset.view = view;
  byId("drag-hint").hidden = !loop.checked || view === "sticker" || svg.hasAttribute("hidden");
  for (const button of document.querySelectorAll("[data-view]:is(button)")) {
    button.setAttribute("aria-pressed", String(button.dataset.view === view));
  }
}

function render(result) {
  const {width, height, sticker, backing, center, bounds, thickness, rim, backingBorder} = result;
  const [x1, y1, x2, y2] = bounds;
  const {border, hole, wall} = ready.settings;
  const padding = Math.max(6, Math.max(width, height) * 0.08);
  const edge = loop.checked ? backingBorder + hole + wall + 0.5 : backingBorder;
  // Keep the camera stable while the tab moves around the outline.
  const margin = Math.max(edge, -x1, -y1, x2 - width, y2 - height) + padding;
  if (!drag) svg.setAttribute("viewBox", [-margin, -margin, width + margin * 2, height + margin * 2].join(" "));
  const image = byId("sticker-image");
  image.setAttribute("href", artwork.url);
  for (const [name, value] of Object.entries(sticker.artworkBox)) image.setAttribute(name, value);
  byId("sticker-clip-shape").setAttribute("d", sticker.path);
  const stickerOutline = byId("sticker-outline");
  stickerOutline.setAttribute("d", sticker.path);
  stickerOutline.setAttribute("fill", ready.settings.color);
  byId("backing-shape").setAttribute("d", backing);
  const rimShape = byId("rim-shape");
  rimShape.toggleAttribute("hidden", !rim);
  rimShape.setAttribute("d", rim?.path ?? "");
  byId("rim-note").textContent = backingBorder - border > 0.0001
    ? `Backing border widened to ${Number(backingBorder.toFixed(2))} mm to support the rim.`
    : "Height is measured from the sticker seat.";
  svg.removeAttribute("hidden");
  byId("empty").hidden = true;
  handle.toggleAttribute("hidden", !center);
  if (center) {
    const scale = svg.getScreenCTM()?.a || 1;
    handle.setAttribute("transform", `translate(${center.join(" ")}) scale(${1 / scale})`);
  }
  const mm = (value) => formatMm.format(value);
  byId("sticker-size").textContent = `${mm(width)} × ${mm(height)} mm`;
  byId("backing-size").textContent = `${mm(x2 - x1)} × ${mm(y2 - y1)} × ${mm(thickness + (rim?.height ?? 0))} mm`;
  updateView();
}

function moveLoop(x, y, width, height) {
  // Keep the target inside the server's coordinate limits while dragging off the stage.
  const clamp = (value) => Math.max(-490, Math.min(490, value));
  customTarget = [clamp(x) / width, clamp(y) / height];
  position.value = "custom";
  if (!drag || performance.now() - drag.lastUpdate >= 55) {
    if (drag) drag.lastUpdate = performance.now();
    scheduleDesign(0);
  }
}

function movePointer(event) {
  if (event.pointerId !== drag?.pointer) return;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(drag.inverse);
  moveLoop(point.x, point.y, drag.width, drag.height);
}

handle.addEventListener("pointerdown", (event) => {
  if (!ready || event.button !== 0) return;
  const {width, height} = ready.result;
  const matrix = svg.getScreenCTM();
  if (!matrix) return;
  event.preventDefault();
  handle.focus();
  svg.setPointerCapture(event.pointerId);
  svg.classList.add("dragging");
  drag = {pointer: event.pointerId, inverse: matrix.inverse(), width, height, lastUpdate: -Infinity};
});
svg.addEventListener("pointermove", movePointer);
svg.addEventListener("pointerup", (event) => {
  if (event.pointerId !== drag?.pointer) return;
  movePointer(event);
  drag = undefined;
  svg.classList.remove("dragging");
  scheduleDesign(0);
});
svg.addEventListener("lostpointercapture", () => {
  drag = undefined;
  svg.classList.remove("dragging");
});
handle.addEventListener("keydown", (event) => {
  const directions = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
  const direction = directions[event.key];
  if (!direction || !ready?.result.center) return;
  event.preventDefault();
  const {center, width, height} = ready.result;
  const previous = customTarget || [center[0] / width, center[1] / height];
  const step = event.shiftKey ? 5 : 1;
  moveLoop(previous[0] * width + direction[0] * step, previous[1] * height + direction[1] * step, width, height);
});
new ResizeObserver(() => {
  if (ready && !drag && !svg.hasAttribute("hidden")) render(ready.result);
}).observe(byId("stage"));

function download(blob, name) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}

function stickerSvg(project) {
  const {width, height, sticker} = project.result;
  const padding = 1;
  const outerWidth = width + padding * 2;
  const outerHeight = height + padding * 2;
  const image = stickerImage(project.artwork, sticker, project.settings.color);
  const svgDocument = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${outerWidth}mm" height="${outerHeight}mm" viewBox="${-padding} ${-padding} ${outerWidth} ${outerHeight}">
  <title>Sticker print and cut</title>
  <image id="Artwork" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="none" xlink:href="${image}"/>
  <path id="CutLine" d="${sticker.path}" fill="none" stroke="#ff0000" stroke-width="0.1"/>
</svg>`;
  return new Blob([svgDocument], {type: "image/svg+xml"});
}

async function exportFile(kind) {
  const project = ready;
  if (!project) return;
  const stem = project.name.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-|-$/g, "") || "keychain";
  exporting = true;
  refreshExports();
  status.textContent = "";
  try {
    if (kind === "backing") {
      download(backingFile(project.result), stem + "-backing.3mf");
    } else if (format.value === "svg") {
      download(stickerSvg(project), stem + "-sticker.svg");
    } else {
      const silhouetteSizing = format.value === "png-72";
      const blob = await printPng(project.artwork, project.result.sticker, project.settings.color, {silhouetteSizing});
      download(blob, stem + (silhouetteSizing ? "-sticker-72dpi.png" : "-sticker.png"));
    }
  } catch (error) {
    status.textContent = error.message;
  } finally {
    exporting = false;
    refreshExports();
  }
}

async function sample() {
  try {
    const response = await fetch(new URL("alpine.png", document.baseURI));
    if (!response.ok) throw new Error("Could not load the sample.");
    const blob = await response.blob();
    if (!source) scheduleArtwork({name: "Alpine sample.png", blob});
  } catch (error) {
    if (!source) markEmpty(error.message);
  }
}

upload.addEventListener("change", () => {
  const file = upload.files[0];
  if (file) scheduleArtwork({name: file.name, blob: file});
  upload.value = "";
});
zone.addEventListener("dragover", (event) => {
  event.preventDefault();
  zone.classList.add("drag-over");
});
zone.addEventListener("dragleave", () => zone.classList.remove("drag-over"));
zone.addEventListener("drop", (event) => {
  event.preventDefault();
  zone.classList.remove("drag-over");
  const file = event.dataTransfer.files[0];
  if (file) scheduleArtwork({name: file.name, blob: file});
});
mode.addEventListener("change", () => scheduleArtwork());
byId("tolerance").addEventListener("input", (event) => {
  byId("tolerance-value").value = event.target.value;
  scheduleArtwork();
});
for (const name of dimensions) byId(name).addEventListener("input", () => scheduleDesign());
byId("sticker-color").addEventListener("input", () => scheduleDesign());
function toggleRim() {
  const fields = byId("rim-fields");
  fields.disabled = fields.hidden = !resinRim.checked;
  scheduleDesign(0);
}
resinRim.addEventListener("change", toggleRim);
position.addEventListener("change", () => {
  customTarget = undefined;
  scheduleDesign(0);
});
loop.addEventListener("change", () => {
  byId("loop-fields").disabled = !loop.checked;
  handle.toggleAttribute("hidden", !loop.checked || !ready?.result.center);
  updateView();
  scheduleDesign(0);
});
document.querySelectorAll(".tabs button").forEach((button) => button.addEventListener("click", () => {
  view = button.dataset.view;
  updateView();
}));
format.addEventListener("change", () => {
  stickerButton.querySelector("small").textContent = format.value === "svg" ? ".SVG" : ".PNG";
});
backingButton.addEventListener("click", () => exportFile("backing"));
stickerButton.addEventListener("click", () => exportFile("sticker"));
byId("help-open").addEventListener("click", () => byId("help").showModal());
byId("sample").addEventListener("click", () => {
  source = undefined;
  sample();
});
markEmpty("Loading the sample…");
toggleRim();
sample();
