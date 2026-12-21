import { useCallback, memo, useEffect, useMemo, useRef, useState } from "react";
import { select } from "d3-selection";
import { zoom, zoomIdentity, type D3ZoomEvent } from "d3-zoom";
import { Plus, Minus, LocateFixed, Network as Links } from "lucide-react";
import { project, width, height, grid, shape, coast } from "./geography";
import { rankColor, type Point } from "./locations";

type RecordLocation = {
  country: string;
  lat?: number;
  lng?: number;
  source: string;
  published?: string;
  title?: string;
};
type Props = {
  points: Point[];
  items: RecordLocation[];
  ranks: string[];
  focus: Point | null;
  choose: (p: Point) => void;
  tab: number;
};
const links = [
  { name: "WHO", pt: project([6.14, 46.2])!, color: "#ffc06e" },
  { name: "CDC", pt: project([-84.39, 33.75])!, color: "#55e5d3" },
  { name: "CDC Travel", pt: project([-84.39, 33.75])!, color: "#b8aaff" },
];
const Base = memo(function Base({
  onCountry,
  selected,
}: {
  onCountry: (name: string) => void;
  selected?: string;
}) {
  return (
    <>
      <defs>
        <linearGradient id="land" x1="0" x2=".6" y1="0" y2="1">
          <stop stopColor="#173943" />
          <stop offset="1" stopColor="#102933" />
        </linearGradient>
      </defs>
      <path
        d={grid}
        stroke="#4f8795"
        opacity=".17"
        fill="none"
        vectorEffect="non-scaling-stroke"
      />
      <g fill="url(#land)" stroke="#34616b" strokeWidth=".7">
        {shape.map(({ d, name }) => (
          <path
            key={name}
            d={d}
            vectorEffect="non-scaling-stroke"
            className={name === selected ? "nation selected" : "nation"}
            onClick={() => onCountry(name)}
          >
            <title>{name}</title>
          </path>
        ))}
      </g>
      <path
        d={coast}
        stroke="#50848b"
        opacity=".75"
        strokeWidth=".85"
        vectorEffect="non-scaling-stroke"
        fill="none"
      />
    </>
  );
});
const Network = memo(function Network({
  items,
  points,
  ranks,
  choose,
  tab,
  focus,
}: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const contentRef = useRef<SVGGElement>(null);
  const [view, setView] = useState(zoomIdentity);
  const [lines, toggle] = useState(false);
  const [hover, show] = useState<Point | null>(null);
  const [bounds, resize] = useState({ w: width, h: height });
  const ratio = Math.min(width / bounds.w, height / bounds.h);
  const frameW = bounds.w * ratio,
    frameH = bounds.h * ratio;
  const left = (width - frameW) / 2,
    top = (height - frameH) / 2;
  const controls = useMemo(
    () =>
      zoom<SVGSVGElement, unknown>()
        .scaleExtent([1, 32])
        .duration(0)
        .filter((event) => {
          if (event.type === "wheel" || event.type === "dblclick") return true;
          return !event.button && !event.ctrlKey;
        })
        .translateExtent([
          [-250, -145],
          [width + 250, height + 145],
        ])
        .on("zoom", (e: D3ZoomEvent<SVGSVGElement, unknown>) => {
          select(contentRef.current).attr("transform", e.transform.toString());
        })
        .on("end", (e: D3ZoomEvent<SVGSVGElement, unknown>) =>
          setView(e.transform),
        ),
    [],
  );
  useEffect(() => {
    const node = ref.current!;
    const svg = select(node);
    svg.call(controls);
    const observer = new ResizeObserver(() =>
      resize({ w: node.clientWidth || width, h: node.clientHeight || height }),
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
  const selectCountry = useCallback(
    (name: string) => {
      const aliases: Record<string, string> = {
        "United States of America": "United States",
        "Dem. Rep. Congo": "Congo, Dem. Rep.",
        "S. Sudan": "South Sudan",
      };
      const location = points.find(
        (p) => p.country === name || p.country === aliases[name],
      );
      if (location) choose({ ...location, all: true });
      else {
        const match = shape.find((s) => s.name === name);
        const coords = match && project.invert?.(match.center);
        if (coords)
          choose({ country: name, lng: coords[0], lat: coords[1], all: true });
      }
    },
    [points, choose],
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
  const previous = useRef(new Set<string>());
  const [updates, highlight] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    const next = new Set<string>();
    const fresh = new Map<string, number>();
    for (const entry of items) {
      const key = JSON.stringify([
        tab,
        entry.country,
        entry.title,
        entry.published,
        entry.lat,
        entry.lng,
      ]);
      next.add(key);
      if (!previous.current.has(key)) fresh.set(entry.country, Date.now());
    }
    previous.current = next;
    if (fresh.size) highlight(fresh);
  }, [items, tab]);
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
      const active =
        p === hover ||
        (focus?.country === p.country &&
          focus.lat === p.lat &&
          focus.lng === p.lng);
      const cluster = places > 1;
      const r =
        count > 1
          ? Math.min(14, 7 + Math.sqrt(count) * 1.5)
          : tab === 1
            ? 4
            : 6;
      const color = rankColor(rank);
      const label =
        (!cluster || rank < 4) &&
        (rank < 6 || view.k > 2) &&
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
          className={"site" + (active ? " active" : "")}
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
          {updates.has(p.country) && (
            <circle
              key={updates.get(p.country)}
              className="update-ring"
              r={r + 3}
              stroke={color}
              fill="none"
              pointerEvents="none"
            />
          )}
          {cluster && (
            <circle
              r={r + 5}
              stroke={color}
              fill="none"
              strokeDasharray="3 3"
            />
          )}
          <circle r={r + 6} fill={color} opacity=".22" />
          <circle
            r={r + 2}
            fill="#08171f"
            stroke={active ? "#fff" : color}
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
          style={{ touchAction: "none" }}
          viewBox={[left, top, frameW, frameH].join(" ")}
          aria-label="World atlas. Scroll or double-click to zoom. Drag to pan."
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
            <Base
              onCountry={selectCountry}
              selected={
                focus?.country === "United States"
                  ? "United States of America"
                  : focus?.country
              }
            />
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
          <span className="cluster-note">Select a ring to zoom</span>
        )}
      </div>
      <div className="maptools" aria-label="Map controls">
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
