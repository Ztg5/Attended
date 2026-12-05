import type { CSSProperties } from "react";
import { geoAlbers, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import statesTopo from "us-atlas/states-10m.json";
import type { RoadTrip } from "@/lib/wrapped";

const W = 800;
const H = 720;
const ROUTE = "oklch(0.85 0.13 85)"; // the summary slide's gold: the trip is the story

/**
 * The year's stadiums in the order you went, joined by arcs that draw themselves
 * leg by leg (pins land as each leg arrives). Framed to the trip, not the whole
 * country, with a minimum span so a regional trip doesn't zoom to street level.
 * Server-rendered SVG; the motion is CSS (`.draw-leg`, `.pin-pop`).
 */
export function RoadTripMap({ trip }: { trip: RoadTrip }) {
  const topo = statesTopo as any;
  const states = feature(topo, topo.objects.states) as any;

  const lngs = trip.stops.map((s) => s.lng);
  const lats = trip.stops.map((s) => s.lat);
  const cx = (Math.min(...lngs) + Math.max(...lngs)) / 2;
  const cy = (Math.min(...lats) + Math.max(...lats)) / 2;
  // Pad the frame so every stop sits well inside the faded edges.
  const spanLng = Math.max(...lngs) - Math.min(...lngs);
  const spanLat = Math.max(...lats) - Math.min(...lats);
  const halfLng = Math.max(spanLng / 2 + Math.max(3, spanLng * 0.22), 9);
  const halfLat = Math.max(spanLat / 2 + Math.max(2.5, spanLat * 0.22), 7);
  const frame = {
    type: "MultiPoint",
    coordinates: [
      [cx - halfLng, cy - halfLat],
      [cx + halfLng, cy + halfLat],
      [cx - halfLng, cy + halfLat],
      [cx + halfLng, cy - halfLat],
    ],
  } as any;
  // Plain Albers (not the AlbersUsa composite): padded frame corners can fall in the
  // ocean or Canada, which the composite projection drops.
  const projection = geoAlbers().fitExtent(
    [
      [16, 16],
      [W - 16, H - 16],
    ],
    frame
  );
  const path = geoPath(projection);

  const pts = trip.stops
    .map((s) => ({ s, xy: projection([s.lng, s.lat]) }))
    .filter((p): p is { s: RoadTrip["stops"][number]; xy: [number, number] } => !!p.xy);

  // Legs spread over ~3s however many there are.
  const legDelay = (k: number) => 500 + k * Math.min(700, 2600 / Math.max(1, pts.length - 1));

  const legs = pts.slice(1).map((b, k) => {
    const a = pts[k];
    const [x1, y1] = a.xy;
    const [x2, y2] = b.xy;
    const dx = x2 - x1;
    const dy = y2 - y1;
    // Arc like a flight path; going back the other way bows to the other side.
    const bow = 0.22 * (k % 2 ? -1 : 1);
    const qx = (x1 + x2) / 2 - dy * bow;
    const qy = (y1 + y2) / 2 + dx * bow;
    return { d: `M${x1},${y1} Q${qx},${qy} ${x2},${y2}`, delay: legDelay(k) };
  });

  // One pin per stadium (a return visit doesn't re-pin), landing with its first arrival.
  const pins = new Map<string, { x: number; y: number; color: string | null; delay: number; first: boolean }>();
  pts.forEach((p, k) => {
    if (!pins.has(p.s.name))
      pins.set(p.s.name, { x: p.xy[0], y: p.xy[1], color: p.s.color, delay: k === 0 ? 300 : legDelay(k - 1) + 650, first: k === 0 });
  });

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      // Edges fade into the stage instead of ending in a hard box.
      className="h-auto w-full [mask-image:radial-gradient(ellipse_at_center,black_48%,transparent_90%)]"
      role="img"
      aria-label={`Map of the trip: ${trip.stops.map((s) => s.name).join(", then ")}`}
    >
      <g>
        {states.features.map((f: any, i: number) => (
          <path key={i} d={path(f) ?? undefined} fill="var(--surface-2)" stroke="var(--border)" strokeWidth={1} />
        ))}
      </g>
      <g fill="none" stroke={ROUTE} strokeWidth={3.5} strokeLinecap="round">
        {legs.map((l, k) => (
          <path key={k} d={l.d} pathLength={1} className="draw-leg" style={{ "--delay": `${l.delay}ms` } as CSSProperties} />
        ))}
      </g>
      <g>
        {[...pins.entries()].map(([name, p]) => (
          <g key={name} className="pin-pop" style={{ "--delay": `${p.delay}ms`, transformOrigin: `${p.x}px ${p.y}px` } as CSSProperties}>
            <circle cx={p.x} cy={p.y} r={p.first ? 11 : 9} fill={p.color ? `#${p.color}` : ROUTE} stroke="white" strokeWidth={3} />
          </g>
        ))}
      </g>
    </svg>
  );
}
