import ClipperLib from "clipper-lib";
import {Delaunay} from "d3-delaunay";
import earcut from "earcut";
import {strToU8, zipSync} from "fflate";

const {Clipper, ClipperOffset, ClipType, EndType, JoinType, PolyFillType, PolyType} = ClipperLib;
const UNITS = 1000;
const MINIMUM_STICKER_CLEARANCE = 0.25;

function toClipper(points) {
  return points.map(([x, y]) => ({X: Math.round(x * UNITS), Y: Math.round(y * UNITS)}));
}

function fromClipper(points) {
  return points.map(({X, Y}) => [X / UNITS, Y / UNITS]);
}

function offset(path, distance, endType) {
  return offsetPaths([path], distance, endType);
}

function offsetPaths(paths, distance, endType) {
  const offsetter = new ClipperOffset(2, 0.02 * UNITS);
  offsetter.AddPaths(paths, JoinType.jtRound, endType);
  const result = [];
  offsetter.Execute(result, distance * UNITS);
  return result;
}

function combine(subject, clips, operation) {
  const clipper = new Clipper(2); // Strictly simple polygons.
  clipper.AddPaths(subject, PolyType.ptSubject, true);
  clipper.AddPaths(clips, PolyType.ptClip, true);
  const result = [];
  clipper.Execute(operation, result, PolyFillType.pftNonZero, PolyFillType.pftNonZero);
  return result;
}

function outerPath(paths) {
  const outer = paths.filter(Clipper.Orientation);
  if (outer.length !== 1) throw new Error("The backing must be one connected piece.");
  return outer[0];
}

function groupPolygons(paths) {
  const outer = paths.filter(Clipper.Orientation).sort((a, b) => Clipper.Area(a) - Clipper.Area(b));
  const groups = outer.map((path) => [path]);
  for (const hole of paths.filter((path) => !Clipper.Orientation(path))) {
    const group = groups.find(([path]) => Clipper.PointInPolygon(hole[0], path) !== 0);
    if (!group) throw new Error("Could not trace the rim around this outline. Try a different rim width.");
    group.push(hole);
  }
  return groups.map((group) => group.map(fromClipper));
}

function circle(center, radius) {
  return toClipper(Array.from({length: 96}, (_, i) => {
    const angle = i * Math.PI / 48;
    return [center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)];
  }));
}

function nearestEdge(ring, [x, y]) {
  let nearest;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[(i + 1) % ring.length];
    const dx = bx - ax;
    const dy = by - ay;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    const fraction = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (length * length)));
    const point = [ax + fraction * dx, ay + fraction * dy];
    const distance = Math.hypot(x - point[0], y - point[1]);
    if (nearest && distance >= nearest.distance) continue;
    nearest = {point, normal: [dy / length, -dx / length], distance};
  }
  return nearest;
}

function loopPlacement(base, target, hole, wall) {
  const outline = fromClipper(base);
  const {point, normal} = nearestEdge(outline, target);
  for (let shift = 0; shift <= wall + 8; shift += 0.35) {
    const distance = hole + 0.52 + shift;
    const center = point.map((coordinate, i) => coordinate + normal[i] * distance);
    const [clipCenter] = toClipper([center]);
    if (Clipper.PointInPolygon(clipCenter, base) !== 0) continue;
    if (nearestEdge(outline, center).distance >= hole + 0.5) return {point, center};
  }
  throw new Error("Move the loop to a less recessed edge.");
}

function pathData(rings) {
  return rings.map((ring) => "M " + ring.map((point) => point.join(",")).join(" L ") + " Z").join(" ");
}

function bounds(ring) {
  return ring.reduce(([left, top, right, bottom], [x, y]) => [
    Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y),
  ], [Infinity, Infinity, -Infinity, -Infinity]);
}

function joinStickerRegions(regions, radius) {
  const points = [];
  const owners = [];
  for (const [owner, region] of regions.entries()) {
    const ring = fromClipper(region);
    for (const [i, [x, y]] of ring.entries()) {
      const [nx, ny] = ring[(i + 1) % ring.length];
      const dx = nx - x;
      const dy = ny - y;
      // Sample long edges too, so a bridge can land on the side of a shape.
      const samples = Math.ceil(Math.hypot(dx, dy) / 1.5);
      for (let j = 0; j < samples; j++) {
        points.push([x + dx * j / samples, y + dy * j / samples]);
        owners.push(owner);
      }
    }
  }
  const triangulation = Delaunay.from(points);
  const edges = [];
  for (const [a, [x, y]] of points.entries()) {
    for (const b of triangulation.neighbors(a)) {
      if (b <= a || owners[a] === owners[b]) continue;
      const [bx, by] = points[b];
      edges.push({a, b, distanceSquared: (bx - x) ** 2 + (by - y) ** 2});
    }
  }
  edges.sort((a, b) => a.distanceSquared - b.distanceSquared);

  // Use only the shortest connections needed to join the regions.
  const parents = regions.map((_, i) => i);
  function root(i) {
    while (i !== parents[i]) {
      parents[i] = parents[parents[i]];
      i = parents[i];
    }
    return i;
  }
  const bridges = [];
  for (const {a, b} of edges) {
    const start = root(owners[a]);
    const end = root(owners[b]);
    if (start === end) continue;
    parents[end] = start;
    bridges.push(...offset(toClipper([points[a], points[b]]), radius, EndType.etOpenRound));
  }
  return combine(regions, bridges, ClipType.ctUnion).filter(Clipper.Orientation);
}

export function designSticker(artwork, width, border) {
  const scale = (width - 2 * border) / artwork.width;
  const regions = artwork.outlines.flatMap((ring) => {
    const path = toClipper(ring.map(([x, y]) => [x * scale, y * scale]));
    if (!Clipper.Orientation(path)) path.reverse();
    return Clipper.SimplifyPolygon(path, PolyFillType.pftNonZero).filter(Clipper.Orientation);
  });
  const expanded = border
    ? regions.flatMap((path) => offset(path, border, EndType.etClosedPolygon))
    : regions;
  let outlines = combine(expanded, [], ClipType.ctUnion).filter(Clipper.Orientation);
  // Keep the neck of each bridge wide enough to survive 72 DPI PNG Auto Trace.
  if (outlines.length > 1) outlines = joinStickerRegions(outlines, Math.max(0.75, border));
  if (outlines.length !== 1) throw new Error("Could not connect the sticker outline. Try adjusting the sticker border.");
  const outline = fromClipper(outlines[0]);
  const [left, top, right, bottom] = bounds(outline);
  const correction = width / (right - left);
  const height = (bottom - top) * correction;
  if (height < 2 || height > 250) throw new Error("Adjust the sticker width so the height is between 2 and 250 mm.");
  const ring = outline.map(([x, y]) => [(x - left) * correction, (y - top) * correction]);
  return {
    width,
    height,
    path: pathData([ring]),
    ring,
    artworkBox: {
      x: -left * correction,
      y: -top * correction,
      width: artwork.width * scale * correction,
      height: artwork.height * scale * correction,
    },
  };
}

export function design(sticker, settings) {
  const {width, thickness, border, loop, wall} = settings;
  const hole = settings.hole / 2;
  const solid = toClipper(sticker.ring);
  const {height} = sticker;
  const rim = settings.rim;
  const backingBorder = rim ? Math.max(border, rim.width + MINIMUM_STICKER_CLEARANCE) : border;
  const base = backingBorder ? outerPath(offset(solid, backingBorder, EndType.etClosedPolygon)) : solid;
  let rings = [base];
  let center = null;
  if (loop) {
    const placement = loopPlacement(base, [settings.target.x, settings.target.y], hole, wall);
    center = placement.center;
    const tab = offset(toClipper([placement.point, center]), hole + wall, EndType.etOpenRound);
    const combined = outerPath(combine([base], tab, ClipType.ctUnion));
    const withHole = combine([combined], [circle(center, hole)], ClipType.ctDifference);
    const outer = outerPath(withHole);
    const inner = withHole.filter((path) => !Clipper.Orientation(path));
    if (inner.length !== 1) throw new Error("The loop needs a closed hole. Try a different position.");
    rings = [outer, ...inner];
  }
  const meshRings = rings.map(fromClipper);
  let raised = null;
  if (rim) {
    // Erode the finished backing. This insets the outer boundary and expands
    // the through-hole into the seat, leaving a raised collar around the hole.
    const seat = offsetPaths(rings, -rim.width, EndType.etClosedPolygon);
    const top = [...rings, ...seat.map((path) => path.slice().reverse())];
    raised = {
      height: rim.height,
      seat: groupPolygons(seat),
      top: groupPolygons(top),
      path: pathData(top.map(fromClipper)),
    };
  }
  return {
    sticker,
    backing: pathData(meshRings),
    rings: meshRings,
    rim: raised,
    backingBorder,
    center,
    width,
    height,
    bounds: bounds(meshRings[0]),
    thickness,
  };
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`;
const RELATIONSHIPS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

export function backingFile(result) {
  const [left, , , bottom] = result.bounds;
  // Use integer micrometres for consistent vertices and winding across each step.
  const prepare = (ring) => ring.map(([x, y]) => [
    Math.round((x - left + 5) * UNITS),
    Math.round((bottom - y + 5) * UNITS),
  ]).reverse();
  const rings = result.rings.map(prepare);
  const baseTop = Math.round(result.thickness * UNITS);
  const faces = [];
  const points = [];
  const indices = new Map();
  function vertex([x, y], z) {
    const key = `${x},${y},${z}`;
    if (!indices.has(key)) {
      indices.set(key, points.length);
      points.push([x, y, z]);
    }
    return indices.get(key);
  }

  function cap(outlines, z, upward = true) {
    const flat = [];
    const holes = [];
    for (const ring of outlines) {
      if (flat.length) holes.push(flat.length);
      for (const point of ring) flat.push(point);
    }
    const triangles = earcut(flat.flat(), holes);
    for (let i = 0; i < triangles.length; i += 3) {
      const [a, b, c] = triangles.slice(i, i + 3).map((index) => flat[index]);
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (!area) continue;
      const triangle = (area > 0) === upward ? [a, b, c] : [a, c, b];
      faces.push(triangle.map((point) => vertex(point, z)));
    }
  }

  function walls(outlines, low, high) {
    for (const ring of outlines) {
      for (const [i, point] of ring.entries()) {
        const next = ring[(i + 1) % ring.length];
        const a = vertex(point, low);
        const b = vertex(next, low);
        const c = vertex(next, high);
        const d = vertex(point, high);
        faces.push([a, b, c], [a, c, d]);
      }
    }
  }

  cap(rings, 0, false);
  if (result.rim) {
    const rimTop = baseTop + Math.round(result.rim.height * UNITS);
    walls(rings, 0, rimTop);
    for (const seat of result.rim.seat) {
      const prepared = seat.map(prepare);
      cap(prepared, baseTop);
      walls(prepared.map((ring) => ring.slice().reverse()), baseTop, rimTop);
    }
    for (const top of result.rim.top) cap(top.map(prepare), rimTop);
  } else {
    walls(rings, 0, baseTop);
    cap(rings, baseTop);
  }

  const boundary = new Set();
  for (const [a, b, c] of faces) {
    for (const [from, to] of [[a, b], [b, c], [c, a]]) {
      if (boundary.delete(`${to}:${from}`)) continue;
      const edge = `${from}:${to}`;
      if (boundary.has(edge)) throw new Error("This outline could not produce a closed mesh. Try adding a backing border.");
      boundary.add(edge);
    }
  }
  if (!faces.length || boundary.size) throw new Error("This outline could not produce a closed mesh. Try adding a backing border.");

  const vertices = points.map(([x, y, z]) =>
    `<vertex x="${x / UNITS}" y="${y / UNITS}" z="${z / UNITS}"/>`
  ).join("");
  const triangles = faces.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join("");
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<resources><object id="1" type="model" name="Keychain backing"><mesh>
<vertices>${vertices}</vertices><triangles>${triangles}</triangles>
</mesh></object></resources><build><item objectid="1"/></build></model>`;
  const archive = zipSync({
    "[Content_Types].xml": strToU8(CONTENT_TYPES),
    "_rels/.rels": strToU8(RELATIONSHIPS),
    "3D/3dmodel.model": strToU8(model),
  });
  return new Blob([archive], {type: "model/3mf"});
}
