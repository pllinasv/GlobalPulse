import { memo, useEffect, useMemo, useRef, useState } from "react";
import { select } from "d3-selection";
import { zoom, zoomIdentity, zoomTransform, type D3ZoomEvent } from "d3-zoom";
import { Plus, Minus, LocateFixed, Network as Links } from "lucide-react";
import { project, width, height, grid, shape, coast } from "./geography";
import { rankColor, type Point } from "./locations";

type RecordLocation = {
  country: string;
  lat?: number;
  lng?: number;
  source: string;
};
type Props = {
  points: Point[];
  items: RecordLocation[];
  ranks: string[];
  choose: (p: Point) => void;
  tab: number;
};
const links = [
  { name: "WHO", pt: project([6.14, 46.2])!, color: "#a45b3c" },
  { name: "CDC", pt: project([-84.39, 33.75])!, color: "#58734b" },
  { name: "CDC Travel", pt: project([-84.39, 33.75])!, color: "#7d6a86" },
];
const Base = memo(function Base() {
  return (
    <>
      <defs>
        <linearGradient id="land" x1="0" x2=".6" y1="0" y2="1">
          <stop stopColor="#e5e4d8" />
          <stop offset="1" stopColor="#cbd4c8" />
        </linearGradient>
      </defs>
      <path
        d={grid}
        stroke="#9ca89c"
        opacity=".17"
        fill="none"
        vectorEffect="non-scaling-stroke"
      />
      <g fill="url(#land)" stroke="#a8b1a3" strokeWidth=".7">
        {shape.map(({ d, name }) => (
          <path
            key={name}
            d={d}
            vectorEffect="non-scaling-stroke"
            className="nation"
          >
            <title>{name}</title>
          </path>
        ))}
      </g>
      <path
        d={coast}
        stroke="#768a70"
        opacity=".75"
        strokeWidth=".85"
        vectorEffect="non-scaling-stroke"
        fill="none"
      />
    </>
  );
});
const Network = memo(function Network({ items, points, ranks, choose, tab }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const contentRef = useRef<SVGGElement>(null);
  const [view, setView] = useState(zoomIdentity);
  const [lines, toggle] = useState(false);
  const [hover, show] = useState<Point | null>(null);
  const [ratio, resize] = useState(1);
  const controls = useMemo(
    () =>
      zoom<SVGSVGElement, unknown>()
        .scaleExtent([1, 32])
        .duration(0)
        .filter((event) => {
          if (event.type === "wheel" || event.type === "dblclick") return true;
          return !event.button && !event.ctrlKey && !!ref.current && zoomTransform(ref.current).k > 1;
        })
        .translateExtent([
          [-80, -70],
          [width + 80, height + 70],
        ])
        .on("zoom", (e: D3ZoomEvent<SVGSVGElement, unknown>) => {
          select(contentRef.current).attr("transform", e.transform.toString());
        })
        .on("end", (e: D3ZoomEvent<SVGSVGElement, unknown>) => setView(e.transform)),
    [],
  );
  useEffect(() => {
    const node = ref.current!;
    const svg = select(node);
    svg.call(controls);
    const observer = new ResizeObserver(() =>
      resize(Math.max(0.75, Math.min(3.2, width / node.clientWidth))),
    );
    observer.observe(node);
    return () => {
      svg.on(".zoom", null);
      observer.disconnect();
    };
  }, [controls]);
  function scale(by: number) {
    controls.scaleBy(select(ref.current!), by);
  }
  function reset() {
    controls.transform(select(ref.current!), zoomIdentity);
  }
  const itemIndex = useMemo(() => {
    const index = new Map<string, RecordLocation[]>();
    for (const item of items) {
      const key = `${item.country}|${item.lat}|${item.lng}`;
      const rows = index.get(key);
      if (rows) rows.push(item);
      else index.set(key, [item]);
    }
    return index;
  }, [items]);
  const sites = useMemo(
    () =>
      points
        .map((p) => {
          const rows = itemIndex.get(`${p.country}|${p.lat}|${p.lng}`) ?? [];
          const agencies = Array.from(
            new Set(
              rows.map((r) =>
                r.source.includes("Travel")
                  ? 2
                  : r.source.startsWith("CDC")
                    ? 1
                    : 0,
              ),
            ),
          );
          return {
            p,
            coords: project([p.lng, p.lat])!,
            count: rows.length,
            agencies,
            rank: ranks.indexOf(p.country),
          };
        })
        .sort((a, b) => a.rank - b.rank),
    [itemIndex, points, ranks],
  );
  const [tx, ty] = [view.x, view.y];
  const unit = ratio / view.k;
  const occupied: number[][] = [];
  function fits(x: number, y: number, n: number) {
    const w = (n * 4 + 10) * unit,
      h = 12 * unit;
    if (
      occupied.some(
        ([a, b, c]) => Math.abs(a - x) < w + c && Math.abs(b - y) < h * 2,
      )
    )
      return false;
    occupied.push([x, y, w]);
    return true;
  }
  // Screen-space groups separate as the user zooms. Keep each anchor at a real site.
  const groups: {
    site: (typeof sites)[number];
    total: number;
    places: number;
  }[] = [];
  for (const site of sites) {
    const [x, y] = site.coords;
    const near =
      view.k < 32 &&
      groups.find(
        ({
          site: {
            coords: [a, b],
          },
        }) => Math.hypot(x - a, y - b) < unit * 29,
      );
    if (near) {
      near.total += site.count;
      near.places++;
    } else groups.push({ site, total: site.count, places: 1 });
  }
  const labeled = new Set<string>();
  const markers = groups.map(
    ({
      site: {
        p,
        coords: [px, py],
        rank,
      },
      total: count,
      places,
    }) => {
      const active = p === hover;
      const cluster = places > 1;
      const r =
        count > 1
          ? Math.min(14, 7 + Math.sqrt(count) * 1.5)
          : tab === 1
            ? 4
            : 6;
      const color = rankColor(rank);
      const label =
        !cluster &&
        (rank < 5 || view.k > 2) &&
        fits(px, py - (r + 11) * unit, p.country.length);
      if (label) labeled.add(p.country);
      function activate() {
        if (!cluster) return choose(p);
        show(null);
        const k = Math.min(32, view.k * 2.6);
        const svg = select(ref.current!);
        controls.scaleTo(svg, k);
        controls.translateTo(svg, px, py);
      }
      return (
        <g
          className="site"
          key={p.country + px + "," + py}
          transform={"translate(" + px + "," + py + ") scale(" + unit + ")"}
          onMouseEnter={() => show(p)}
          onMouseLeave={() => show(null)}
          onClick={(e) => {
            e.stopPropagation();
            activate();
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          role="button"
          aria-label={
            cluster
              ? "Zoom into " + places + " locations near " + p.country
              : p.country + " · " + count
          }
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              activate();
            }
          }}
        >
          {cluster && (
            <circle
              r={r + 5}
              stroke={color}
              fill="none"
              strokeDasharray="3 3"
            />
          )}
          <circle r={r + 6} fill={color} opacity=".13" />
          <circle
            r={r + 2}
            fill="#071013"
            stroke={color}
            strokeWidth={active ? 3 : 1.2}
          />
          <circle r={r - 1} fill={color} />
          {count > 1 && (
            <text className="marker-count" y="3.5">
              {count}
            </text>
          )}
          {label && !active && <text y={-r - 8}>{p.country}</text>}
        </g>
      );
    },
  );
  return (
    <>
      <div className="network">
        <svg
          ref={ref}
          style={{ cursor: view.k > 1 ? "grab" : "default", touchAction: view.k > 1 ? "none" : "pan-y" }}
          viewBox={"0 0 " + width + " " + height}
          aria-label="World atlas. Scroll or double-click to zoom. Drag to pan after zooming in."
          tabIndex={0}
          onKeyDown={(e) => {
            const move: Record<string, [number, number]> = {
              ArrowUp: [0, 80],
              ArrowDown: [0, -80],
              ArrowLeft: [80, 0],
              ArrowRight: [-80, 0],
            };
            if (move[e.key]) {
              e.preventDefault();
              const [x, y] = move[e.key];
              controls.translateBy(
                select(ref.current!),
                x / view.k,
                y / view.k,
              );
            }
            if (e.key === "+" || e.key === "=") scale(1.5);
            if (e.key === "-") scale(1 / 1.5);
            if (e.key === "Home") reset();
          }}
        >
          <g ref={contentRef} transform={view.toString()}>
            <Base />
            {tab === 0 &&
              lines &&
              sites.map(({ p, coords: [x, y], agencies }, i) =>
                agencies.map((j) => {
                  const {
                    pt: [a, b],
                    color,
                  } = links[j];
                  const d =
                    "M" +
                    a +
                    " " +
                    b +
                    " Q" +
                    (a + x) / 2 +
                    " " +
                    (Math.min(y, b) -
                      Math.min(160, Math.abs(a - x) * 0.31 + 30)) +
                    " " +
                    x +
                    " " +
                    y;
                  return (
                    <g
                      key={i + "-" + j}
                      fill="none"
                      stroke={color}
                      opacity={hover && hover !== p ? 0.12 : 0.9}
                    >
                      <path d={d} strokeWidth={unit} opacity=".65" />
                      <path
                        className="pulse-route"
                        d={d}
                        strokeWidth={unit * 2}
                        strokeDasharray="9 850"
                        style={{ animationDelay: -i * 0.37 + "s" }}
                      />
                    </g>
                  );
                }),
              )}
            {view.k > 1.3 &&
              shape.map(({ center: [x, y], size, name }) => {
                if (
                  labeled.has(name) ||
                  size < 50 * unit ||
                  x * view.k + tx < 0 ||
                  y * view.k + ty < 0 ||
                  x * view.k + tx > width ||
                  y * view.k + ty > height ||
                  !fits(x, y, name.length)
                )
                  return null;
                return (
                  <text
                    key={name}
                    transform={
                      "translate(" + x + "," + y + ") scale(" + unit + ")"
                    }
                    className="country-name"
                  >
                    {name}
                  </text>
                );
              })}
            {markers}
            {hover && points.includes(hover) && (
              <text
                transform={
                  "translate(" +
                  project([hover.lng, hover.lat])!.join(",") +
                  ") scale(" +
                  unit +
                  ")"
                }
                y="-24"
              >
                {groups.find((g) => g.site.p === hover && g.places > 1)?.places
                  ? "Zoom near " + hover.country
                  : hover.country}
              </text>
            )}
          </g>
        </svg>
        <span className="credit">Natural Earth · 1:110m</span>
        {groups.some((g) => g.places > 1) && (
          <span className="cluster-note">
            Select a dotted ring to zoom into nearby locations
          </span>
        )}
      </div>
      <div className="maptools">
        <button
          aria-label="Zoom out"
          disabled={view.k <= 1}
          onClick={() => scale(1 / 1.6)}
        >
          <Minus />
        </button>
        <output>{+view.k.toFixed(1)}×</output>
        <button
          aria-label="Zoom in"
          disabled={view.k >= 32}
          onClick={() => scale(1.6)}
        >
          <Plus />
        </button>
        <button title="Reset map" aria-label="Reset map" onClick={reset}>
          <LocateFixed />
        </button>
        {tab === 0 && (
          <button
            title="Publication links"
            aria-label="Source links"
            aria-pressed={lines}
            onClick={() => toggle(!lines)}
          >
            <Links />
          </button>
        )}
      </div>
      {tab === 0 && lines && (
        <div className="map-key">
          Publication links
          {links.map((l) => (
            <span key={l.name}>
              <i style={{ background: l.color }} />
              {l.name}
            </span>
          ))}
        </div>
      )}
    </>
  );
});
export default Network;
