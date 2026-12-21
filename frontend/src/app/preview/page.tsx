"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alerts, Comparison, Modal, Report } from "./Insights";
import { unseen, type Watch } from "./analysis";
import { flushSync } from "react-dom";
import {
  Bell,
  Download,
  ChartLine,
  Delete,
  Activity,
  ArrowUpRight,
  Search,
  X,
  ChevronDown,
  RotateCw,
  Layers3,
  Play,
  Pause,
  SkipForward,
  LayoutDashboard,
  FlaskConical,
  PanelsTopLeft,
  ChartNoAxesColumn,
  ListOrdered,
  History,
  Check,
  Menu,
  PanelTopOpen,
  Maximize,
  Minimize,
} from "lucide-react";
import { useAccount } from "../Session";
import { Panel, layoutKey } from "./Panel";
import CountryHistory from "./CountryHistory";
import { locationName } from "./geography";
import BrandMark from "../BrandMark";
import dynamic from "next/dynamic";
import Link from "next/link";
import { type Point, rankColor } from "./locations";
const NetworkMap = dynamic(() => import("./Network"), {
  ssr: false,
  loading: () => <div className="network">Loading atlas…</div>,
});

import "./preview.css";
import "./network.css";

type Entry = {
  code?: string;
  title: string;
  source: string;
  url: string;
  country: string;
  published?: string;
  region?: string;
  lat?: number;
  lng?: number;
};
type Reports = {
  reports: Entry[];
  countries: (Point & { name: string; code: string })[];
  indicators: {
    code: string;
    country: string;
    value: number;
    year: string;
    url: string;
    region: string;
  }[];
  report_status: string;
  indicator_status: string;
};
type Events = {
  news: Entry[];
  earthquakes: Entry[];
  disasters: Entry[];
  status: Record<string, string>;
};
type Hotspots = {
  status: string;
  limit: number;
  age_seconds: number | null;
  items: {
    lat: number;
    lng: number;
    published: string;
    source: string;
    url: string;
    satellite: string;
    confidence: number;
    frp_mw: number;
  }[];
};
const tabs = ["Outbreaks", "Life expectancy", "Events", "Hotspots"];
const colors = ["#55e5d3", "#88bfff", "#ffb35a", "#f38d7d"];
function useFeed<T>(url: string, retry: number, enabled = true) {
  const [data, set] = useState<T>();
  const [error, fail] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const probe = new AbortController();
    let finished = false;
    const probeTimeout = window.setTimeout(() => probe.abort(), 6000);
    fetch("/api/health", { signal: probe.signal })
      .then((response) => {
        if (!response.ok) throw new Error("API unavailable");
      })
      .catch(() => {
        if (!finished && !controller.signal.aborted) {
          fail(true);
          controller.abort();
        }
      })
      .finally(() => window.clearTimeout(probeTimeout));
    const timeout = window.setTimeout(() => {
      fail(true);
      controller.abort();
    }, 30000);
    fail(false);
    fetch(url, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw Error();
        return response.json();
      })
      .then((payload) => {
        set(payload);
        fail(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      })
      .finally(() => {
        finished = true;
        window.clearTimeout(timeout);
        probe.abort();
      });
    return () => {
      finished = true;
      window.clearTimeout(timeout);
      window.clearTimeout(probeTimeout);
      controller.abort();
      probe.abort();
    };
  }, [url, retry, enabled]);
  return { data, error };
}
function toDate(raw?: string) {
  if (!raw) return new Date(NaN);
  const date = new Date(
    raw.replace(
      /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,
      "$1-$2-$3T$4:$5:$6Z",
    ),
  );
  return date;
}
function formatDate(raw?: string) {
  const date = toDate(raw);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
}
const windows = {
  total: "Summary",
  rank: "Ranking",
  search: "Search",
  time: "Timeline",
};
type Widget = keyof typeof windows;
const widgetIds = Object.keys(windows) as Widget[];
const icons = {
  total: Activity,
  rank: ListOrdered,
  search: Search,
  time: History,
};

function Clock() {
  const [clock, tick] = useState("");
  useEffect(() => {
    function update() {
      tick(new Date().toISOString().slice(11, 19) + " UTC");
    }
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);
  return <time>{clock}</time>;
}

export default function Preview() {
  const accountKey = layoutKey(useAccount().id);
  const [slot, switchSlot] = useState("1");
  const storage = accountKey + "layout-" + slot + ":";
  const [present, presenting] = useState(false);
  const [speed, pace] = useState(1);
  function endShow() {
    presenting(false);
    if (document.fullscreenElement) void document.exitFullscreen();
  }
  const [menu, setMenu] = useState<"panels" | "layers" | "app" | null>(null);
  const [hidden, hide] = useState<Widget[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(accountKey + "slot");
      if (saved && saved !== slot && ["1", "2", "3"].includes(saved)) {
        switchSlot(saved);
        return;
      }
      const ids = JSON.parse(localStorage.getItem(storage + "hidden") || "[]");
      if (Array.isArray(ids)) hide(widgetIds.filter((id) => ids.includes(id)));
    } catch {
      /* Start with all windows. */
    }
    setReady(true);
  }, [storage, accountKey, slot]);
  useEffect(() => {
    if (ready) {
      try {
        localStorage.setItem(storage + "hidden", JSON.stringify(hidden));
      } catch {
        /* Private browsing may disable storage. */
      }
    }
  }, [hidden, ready, storage]);
  const [order, stack] = useState<string[]>([...widgetIds, "feed"]);
  const [layout, resetLayout] = useState(0);
  const [full, fullscreen] = useState(false);
  useEffect(() => {
    const changed = () => {
      fullscreen(!!document.fullscreenElement);
      if (!document.fullscreenElement) presenting(false);
    };
    const close = (e: PointerEvent) => {
      if (!(e.target as Element).closest(".flyout")) setMenu(null);
    };
    document.addEventListener("fullscreenchange", changed);
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      document.removeEventListener("pointerdown", close);
    };
  }, []);
  const raise = useCallback(
    (id: string) =>
      stack((old) =>
        old[old.length - 1] === id ? old : [...old.filter((k) => k !== id), id],
      ),
    [],
  );
  function toggle(id: Widget) {
    hide((old) =>
      old.includes(id) ? old.filter((k) => k !== id) : [...old, id],
    );
    raise(id);
    if (id === "time") play(false);
  }
  function panel(id: Widget) {
    return {
      id,
      prefix: storage,
      front: order.indexOf(id) + 2,
      raise: () => raise(id),
      onClose: () => toggle(id),
    };
  }
  function arrange() {
    try {
      for (const id of [...widgetIds, "feed"])
        for (const suffix of ["", ":size", ":mini"])
          localStorage.removeItem(storage + id + suffix);
    } catch {
      /* The default layout also works without storage. */
    }
    resetLayout((v) => v + 1);
    hide([]);
    setMenu(null);
  }

  const [retry, refresh] = useState(0);
  const health = useFeed<Reports>("/api/reports", retry);
  const events = useFeed<Events>("/api/events", retry);
  const [tab, setTab] = useState(0);
  const [outbreakYear, setOutbreakYear] = useState("");
  const searchField = useRef<HTMLInputElement>(null);
  const [query, search] = useState("");
  const [region, filter] = useState("");
  const [focus, select] = useState<Point | null>(null);
  const [dialog, show] = useState<
    "Compare countries" | "Alerts" | "Export report" | null
  >(null);
  const [rules, watch] = useState<Watch[]>([]);
  const [storageError, failSave] = useState(false);
  function save(next: Watch[]) {
    watch(next);
    try {
      localStorage.setItem(accountKey + "alerts", JSON.stringify(next));
      failSave(false);
    } catch {
      failSave(true);
    }
  }
  useEffect(() => {
    try {
      const data = JSON.parse(
        localStorage.getItem(accountKey + "alerts") || "[]",
      );
      if (Array.isArray(data))
        watch(
          data.filter(
            (r) =>
              r &&
              [0, 1, 2, 3].includes(r.layer) &&
              Array.isArray(r.seen) &&
              typeof r.country === "string",
          ),
        );
    } catch {}
    const params = new URLSearchParams(location.search);
    const layer = Number(params.get("layer"));
    if (tabs[layer]) setTab(layer);
    if (params.get("q")) {
      search(params.get("q")!);
      open(true);
      raise("feed");
    }
    const timer = setInterval(() => {
      if (!document.hidden) refresh((n) => n + 1);
    }, 60000);
    return () => clearInterval(timer);
  }, [accountKey, raise]);
  const fires = useFeed<Hotspots>(
    "/api/hotspots",
    retry,
    tab === 3 || dialog === "Alerts" || rules.some((r) => r.layer === 3),
  );
  const feed = tab === 3 ? fires : tab === 2 ? events : health;
  const layers = useMemo(
    () =>
      tabs.map((_, tab): Entry[] => {
        if (tab === 3) {
          return (fires.data?.items ?? []).map((r) => ({
            ...r,
            country: locationName(r.lng, r.lat),
            title: `MODIS ${r.satellite} · ${r.frp_mw} MW · confidence ${r.confidence}/100 · ${r.published.slice(11, 16)} UTC · ${r.lat.toFixed(3)}°, ${r.lng.toFixed(3)}°`,
          }));
        }
        const data = health.data;
        if (tab === 2) {
          const e = events.data;
          return e
            ? [...e.disasters, ...e.earthquakes, ...e.news].map((item) => ({
                ...item,
                country: item.country || item.source,
              }))
            : [];
        }
        if (!data) return [];
        if (!tab)
          return data.reports.map((r) => ({
            ...r,
            title: r.title.replace(/<\/?(?:em|i|b|strong)>/gi, ""),
          }));
        return data.indicators.map((i) => {
          const p = data.countries.find((c) => c.code === i.code);
          return {
            ...i,
            lat: p?.lat,
            lng: p?.lng,
            title: i.value + " years at birth",
            published: i.year,
            source: "World Bank",
          };
        });
      }),
    [health.data, events.data, fires.data],
  );
  const records = layers[tab];
  const unread = useMemo(
    () => rules.reduce((n, r) => n + unseen(r, layers[r.layer]).length, 0),
    [rules, layers],
  );
  function launch(tool: typeof dialog) {
    setMenu(null);
    play(false);
    show(tool);
  }

  const outbreakYears = useMemo(
    () =>
      Array.from(
        new Set(
          (health.data?.reports ?? [])
            .map((report) => toDate(report.published).getUTCFullYear())
            .filter(Number.isFinite),
        ),
      ).sort((a, b) => b - a),
    [health.data],
  );
  const timelineRecords = useMemo(
    () =>
      tab === 0 && outbreakYear
        ? records.filter(
            (record) =>
              toDate(record.published).getUTCFullYear() ===
              Number(outbreakYear),
          )
        : records,
    [records, tab, outbreakYear],
  );
  const [drawer, open] = useState(false);

  const [playing, play] = useState(false);
  const [step, seek] = useState<number | null>(null);
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        if (present) {
          presenting(false);
          return;
        }
        if (drawer && !menu) {
          open(false);
          select(null);
        }
        setMenu(null);
      }
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [drawer, menu, present]);
  const dates = useMemo(
    () =>
      Array.from(
        new Set(
          timelineRecords
            .map((r) => toDate(r.published).getTime())
            .filter(Number.isFinite),
        ),
      ).sort((a, b) => a - b),
    [timelineRecords],
  );
  const last = Math.max(0, dates.length - 1);
  const index = Math.min(step ?? last, last);
  useEffect(() => {
    if (!playing) return;
    if (index >= last) {
      play(false);
      return;
    }
    const timer = setTimeout(() => seek(index + 1), 900 / speed);
    return () => clearTimeout(timer);
  }, [index, last, playing, speed]);
  const matches = useMemo(
    () =>
      timelineRecords.filter(
        (r) =>
          (index === last || toDate(r.published).getTime() <= dates[index]) &&
          (!region || r.region === region) &&
          [r.title, r.country, r.source, r.region]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      ),
    [timelineRecords, query, region, index, last, dates],
  );
  const points = useMemo(
    () =>
      Array.from(
        new Map(
          matches
            .filter(
              (r): r is Entry & Point =>
                typeof r.lat === "number" && typeof r.lng === "number",
            )
            .map((r) => [r.country + r.lat + "," + r.lng, r]),
        ).values(),
      ),
    [matches],
  );
  const list = matches.filter(
    (r) =>
      !focus ||
      (focus.country === r.country &&
        (focus.all || (focus.lat === r.lat && focus.lng === r.lng))),
  );
  const unavailable =
    tab === 3
      ? fires.data?.status === "unavailable"
      : tab === 2
        ? Object.values(events.data?.status ?? {}).includes("unavailable")
        : Object.entries(health.data ?? {}).some(
            ([k, v]) =>
              v === "unavailable" &&
              (tab === 1 ? k === "indicator_status" : k !== "indicator_status"),
          );
  const ranked = useMemo(() => {
    const grouped = new Map<string, number>();
    for (const item of matches)
      grouped.set(item.country, (grouped.get(item.country) || 0) + 1);
    return Array.from(grouped).sort((a, b) => b[1] - a[1]);
  }, [matches]);
  const ranks = useMemo(() => ranked.map(([name]) => name), [ranked]);
  const top = ranked.slice(0, 6);
  const sources = Array.from(new Set(matches.map((m) => m.source)));
  const choose = useCallback(
    (p: Point | null) => {
      select(p);
      open(!!p);
      if (p) {
        document
          .querySelector<HTMLButtonElement>(".panel-feed[data-mini=true] .fold")
          ?.click();
        raise("feed");
      }
      play(false);
    },
    [raise],
  );
  function reset(t: number) {
    play(false);
    seek(null);
    open(false);
    select(null);
    filter("");
    setOutbreakYear("");
    search("");
    setTab(t);
    setMenu(null);
  }
  function changeOutbreakYear(year: string) {
    setOutbreakYear(year);
    seek(null);
    play(false);
    select(null);
  }
  function showFeed() {
    play(false);
    open(true);
    raise("feed");
  }
  const buckets = useMemo(() => {
    const bins = Array<number>(40).fill(0);
    const positions = new Map(dates.map((date, i) => [date, i]));
    for (const entry of timelineRecords) {
      const n = positions.get(toDate(entry.published).getTime());
      if (n !== undefined) bins[Math.floor((n * bins.length) / dates.length)]++;
    }
    return bins;
  }, [dates, timelineRecords]);
  const filterActive = query || region || outbreakYear || index !== last;
  const status = feed.error
    ? "Offline"
    : !feed.data
      ? "Connecting"
      : unavailable
        ? "Partial data"
        : (tab === 3 && fires.data?.status === "stale") ||
            (tab === 2 &&
              Object.values(events.data?.status ?? {}).includes("stale"))
          ? "Saved data"
          : "Connected";

  return (
    <main className="nova" data-present={present}>
      {present && (
        <button className="exit-show" onClick={endShow}>
          Exit presentation · Esc
        </button>
      )}
      {dialog && (
        <Modal title={dialog} close={() => show(null)}>
          {dialog === "Compare countries" ? (
            <Comparison countries={health.data?.countries ?? []} />
          ) : dialog === "Alerts" ? (
            <>
              {storageError && (
                <p role="alert">Storage unavailable. Changes are temporary.</p>
              )}
              <Alerts
                rules={rules}
                save={save}
                layers={layers}
                names={tabs}
                tab={tab}
                countries={health.data?.countries ?? []}
              />
            </>
          ) : (
            <Report
              rows={list}
              label={[
                tabs[tab],
                focus?.country,
                region,
                query,
                outbreakYear,
                index !== last && new Date(dates[index]).toISOString(),
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          )}
        </Modal>
      )}
      <section className="sky" aria-label="Interactive atlas">
        <NetworkMap
          focus={focus}
          tab={tab}
          items={matches}
          points={points}
          ranks={ranks}
          choose={choose}
        />
        <div className="identity flyout">
          <button
            aria-expanded={menu === "app"}
            aria-label="Open GlobalPulse menu"
            onClick={() => setMenu(menu === "app" ? null : "app")}
          >
            <Menu size={18} />
            <BrandMark size={30} />
            GlobalPulse{unread > 0 && <b className="unread">{unread}</b>}
          </button>
          {menu === "app" && (
            <div className="popover">
              <button
                onClick={() => {
                  setMenu(null);
                  presenting(true);
                  if (!document.fullscreenElement)
                    void document.documentElement
                      .requestFullscreen?.()
                      .catch(() => {});
                }}
              >
                <Maximize />
                Presentation
              </button>
              <button
                onClick={() => {
                  setMenu(null);
                  window.dispatchEvent(new Event("atlas-search"));
                }}
              >
                <Search />
                Global search · ⌘K
              </button>
              <button onClick={() => launch("Compare countries")}>
                <ChartLine />
                Compare countries
              </button>
              <button onClick={() => launch("Alerts")}>
                <Bell />
                Alerts {unread || ""}
              </button>
              <button onClick={() => launch("Export report")}>
                <Download />
                Export report
              </button>
              <Link href="/dashboard">
                <LayoutDashboard />
                Dashboard
              </Link>
              <Link href="/simulations">
                <FlaskConical />
                Simulations
              </Link>
              <button
                onClick={() => {
                  refresh((n) => n + 1);
                  setMenu(null);
                }}
              >
                <RotateCw />
                Refresh data
              </button>
            </div>
          )}
        </div>

        <div className="layer-switch flyout">
          <button
            aria-expanded={menu === "layers"}
            onClick={() => setMenu(menu === "layers" ? null : "layers")}
          >
            <Layers3 />
            {tabs[tab]}
            <ChevronDown />
          </button>
          {menu === "layers" && (
            <div className="popover">
              {tabs.map((name, i) => (
                <button
                  key={name}
                  onClick={() => reset(i)}
                  aria-pressed={tab === i}
                >
                  <i style={{ background: colors[i] }} />
                  {name}
                  {tab === i && <Check />}
                </button>
              ))}
              {tab === 0 && (
                <label>
                  Year
                  <select
                    aria-label="Outbreak notice year"
                    value={outbreakYear}
                    onChange={(e) => changeOutbreakYear(e.target.value)}
                  >
                    <option value="">All years</option>
                    {outbreakYears.map((y) => (
                      <option key={y}>{y}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
        </div>

        <div className="tools flyout">
          <button
            title="Manage windows"
            aria-label="Manage windows"
            aria-expanded={menu === "panels"}
            onClick={() => setMenu(menu === "panels" ? null : "panels")}
          >
            <PanelsTopLeft />
          </button>
          <button
            title="Search records"
            aria-label="Search records"
            onClick={() => {
              setMenu(null);
              select(null);
              if (hidden.includes("search"))
                flushSync(() =>
                  hide((old) => old.filter((id) => id !== "search")),
                );
              const restore = searchField.current
                ?.closest(".panel[data-mini=true]")
                ?.querySelector<HTMLButtonElement>(".fold");
              if (restore) flushSync(() => restore.click());
              raise("search");
              searchField.current?.focus();
            }}
          >
            <Search />
          </button>
          <button
            title="Activity feed"
            aria-label="Activity feed"
            aria-pressed={drawer}
            onClick={() => {
              setMenu(null);
              if (drawer) choose(null);
              else showFeed();
            }}
          >
            <PanelTopOpen />
          </button>
          <Link
            href="/simulations"
            aria-label="Simulations"
            title="Simulations"
          >
            <FlaskConical />
          </Link>
          <Link href="/dashboard" aria-label="Dashboard" title="Dashboard">
            <LayoutDashboard />
          </Link>
          {ready && document.fullscreenEnabled && (
            <button
              title="Toggle full screen"
              aria-label="Toggle full screen"
              onClick={() => {
                setMenu(null);
                if (document.fullscreenElement) void document.exitFullscreen();
                else
                  void document.documentElement
                    .requestFullscreen()
                    .catch(() => {});
              }}
            >
              {full ? <Minimize /> : <Maximize />}
            </button>
          )}
          {menu === "panels" && (
            <div className="popover">
              <label>
                Layout
                <select
                  aria-label="Window layout"
                  value={slot}
                  onChange={(e) => {
                    const next = e.target.value;
                    try {
                      localStorage.setItem(accountKey + "slot", next);
                    } catch {}
                    setReady(false);
                    hide([]);
                    switchSlot(next);
                    choose(null);
                  }}
                >
                  {["1", "2", "3"].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              {widgetIds.map((id) => {
                const Icon = icons[id];
                return (
                  <button
                    key={id}
                    aria-pressed={!hidden.includes(id)}
                    onClick={() => toggle(id)}
                  >
                    <Icon />
                    {windows[id]}
                    {!hidden.includes(id) && <Check />}
                  </button>
                );
              })}
              <button
                onClick={() => {
                  hide(hidden.length === 4 ? [] : widgetIds);
                  play(false);
                  choose(null);
                  setMenu(null);
                }}
              >
                <ChartNoAxesColumn />
                {hidden.length === 4 ? "Show all" : "Hide all"}
              </button>
              <button onClick={arrange}>
                <RotateCw />
                Reset layout
              </button>
            </div>
          )}
        </div>

        <div key={slot + "-" + layout} className="windows">
          {!hidden.includes("search") && (
            <Panel {...panel("search")} title="Search">
              <div className="query">
                <Search size={17} />
                <input
                  ref={searchField}
                  aria-label="Search atlas"
                  placeholder={
                    tab === 3
                      ? "Search locations or satellites"
                      : "Search countries, topics or sources"
                  }
                  value={query}
                  onChange={(e) => {
                    select(null);
                    search(e.target.value);
                    showFeed();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") showFeed();
                  }}
                />
                {query && (
                  <button
                    aria-label="Clear search"
                    onClick={() => {
                      search("");
                      select(null);
                    }}
                  >
                    <Delete />
                  </button>
                )}
              </div>
            </Panel>
          )}
          {!hidden.includes("total") && (
            <Panel
              {...panel("total")}
              title={
                [
                  "Total notices",
                  "Country estimates",
                  "Total events",
                  "Detections shown",
                ][tab]
              }
            >
              <button
                className="summary"
                onClick={() => {
                  select(null);
                  showFeed();
                }}
              >
                <strong>
                  {feed.data ? matches.length.toLocaleString("en-US") : "—"}
                </strong>
                <span>
                  {points.length} mapped
                  <br />
                  {tab === 3
                    ? "NASA FIRMS"
                    : sources.length +
                      (sources.length === 1 ? " source" : " sources")}
                </span>
                <ArrowUpRight />
              </button>
              {tab === 3 && (
                <small>
                  MODIS · 24 h · up to 500 by power · confidence ≥80/100.
                  Multiple detections may refer to one fire.
                </small>
              )}
            </Panel>
          )}
          {!hidden.includes("rank") && (
            <Panel
              {...panel("rank")}
              title={
                [
                  "Top countries",
                  "Countries",
                  "Top locations",
                  "Hotspot locations",
                ][tab]
              }
            >
              <div className="ranking">
                {top.map(([name, total], i) => {
                  const point = points.find((p) => p.country === name);
                  return (
                    <button
                      key={name}
                      onClick={() => {
                        if (point && tab < 2) choose(point);
                        else if (point) choose({ ...point, all: true });
                        else {
                          select(null);
                          search(name);
                          showFeed();
                        }
                      }}
                    >
                      <i style={{ background: rankColor(i) }} />
                      <span>{name}</span>
                      <span className="meter">
                        <span
                          style={{
                            width: (100 * total) / top[0][1] + "%",
                            background: rankColor(i),
                          }}
                        />
                      </span>
                      <b>
                        {tab === 1
                          ? matches
                              .find((r) => r.country === name)
                              ?.title.split(" ")[0] + " yr"
                          : total}
                      </b>
                    </button>
                  );
                })}
                {!top.length && (
                  <small>
                    {!feed.data ? "Waiting for data" : "No matching records"}
                  </small>
                )}
              </div>
            </Panel>
          )}
          {!hidden.includes("time") && (
            <Panel {...panel("time")} title="Timeline">
              <div className="timeline">
                <button
                  aria-label={playing ? "Pause timeline" : "Play timeline"}
                  disabled={!last}
                  onClick={() => {
                    if (index === last) seek(0);
                    play(!playing);
                    select(null);
                  }}
                >
                  {playing ? <Pause /> : <Play />}
                </button>
                <button
                  className="speed"
                  title="Replay speed"
                  aria-label="Replay speed"
                  onClick={() => pace(speed === 4 ? 0.5 : speed * 2)}
                >
                  {speed}×
                </button>
                <div className="scrubber">
                  <div aria-hidden="true">
                    {buckets.map((n, i) => (
                      <i
                        key={i}
                        style={{
                          height: Math.max(
                            2,
                            (26 * n) / Math.max(1, ...buckets),
                          ),
                          opacity: i / 40 <= index / (last || 1) ? 1 : 0.28,
                        }}
                      />
                    ))}
                  </div>
                  <input
                    aria-label="Publication timeline"
                    type="range"
                    min={0}
                    max={last}
                    disabled={!last}
                    value={index}
                    onChange={(e) => {
                      play(false);
                      seek(+e.target.value);
                      select(null);
                    }}
                  />
                </div>
                <button
                  aria-label="Latest"
                  title="Latest"
                  onClick={() => {
                    play(false);
                    seek(null);
                  }}
                >
                  <SkipForward />
                </button>
                <output>
                  {!dates.length
                    ? "No dates"
                    : index === last
                      ? "All records"
                      : tab === 1
                        ? new Date(dates[index]).getUTCFullYear()
                        : formatDate(new Date(dates[index]).toISOString()) +
                          (tab === 3
                            ? " " +
                              new Date(dates[index])
                                .toISOString()
                                .slice(11, 16) +
                              " UTC"
                            : "")}
                </output>
              </div>
            </Panel>
          )}
          {drawer && (
            <Panel
              prefix={storage}
              id="feed"
              title={focus?.country || "Activity feed"}
              front={order.indexOf("feed") + 2}
              raise={() => raise("feed")}
              onClose={() => choose(null)}
            >
              <div className="feed">
                <div className="filterline">
                  {tab === 0 && (
                    <label className="year-filter">
                      <span>Year</span>
                      <select
                        aria-label="Feed outbreak notice year"
                        value={outbreakYear}
                        onChange={(e) => changeOutbreakYear(e.target.value)}
                      >
                        <option value="">All years</option>
                        {outbreakYears.map((year) => (
                          <option key={year} value={year}>
                            {year}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {focus ? (
                    <button onClick={() => select(null)}>
                      {focus.country}
                      <X size={15} />
                    </button>
                  ) : tab < 2 ? (
                    <label>
                      <select
                        aria-label="Region"
                        value={region}
                        onChange={(e) => filter(e.target.value)}
                      >
                        <option value="">All regions</option>
                        {Array.from(new Set(records.map((r) => r.region)))
                          .sort()
                          .map((r) => (
                            <option key={r}>{r}</option>
                          ))}
                      </select>
                      <ChevronDown size={14} />
                    </label>
                  ) : (
                    <span>Global coverage</span>
                  )}
                  <span>
                    {list.length} {list.length === 1 ? "result" : "results"}
                  </span>
                </div>
                {tab === 3 && (
                  <small>
                    NASA FIRMS · MODIS 24 h · {fires.data?.status}. Multiple
                    pixels can belong to one fire. Country labels are
                    approximate.
                  </small>
                )}
                {unavailable && <small>Some sources are unavailable.</small>}
                <div
                  className="stream"
                  key={tab + query + region + outbreakYear + focus?.country}
                >
                  {feed.error ? (
                    <p>
                      Data service unavailable. Check that the backend is
                      running, then retry.
                    </p>
                  ) : !feed.data ? (
                    <p>Loading sources…</p>
                  ) : !list.length ? (
                    <p>
                      {focus ? "No matching records here. " : "No results. "}
                      <button onClick={() => reset(tab)}>Clear filters</button>
                    </p>
                  ) : null}
                  {focus && list.length > 0 && tab < 2 && (
                    <CountryHistory
                      key={tab + focus.country}
                      code={tab === 1 ? list[0].code : undefined}
                      cutoff={Number(list[0].published?.slice(0, 4))}
                      years={list
                        .map((r) => toDate(r.published).getUTCFullYear())
                        .filter(Number.isFinite)}
                    />
                  )}
                  {list.map((r, i) => {
                    const p = points.find(
                      (p) =>
                        p.country === r.country &&
                        p.lat === r.lat &&
                        p.lng === r.lng,
                    );
                    const date =
                      tab === 1 ? r.published : formatDate(r.published);
                    return (
                      <article key={r.url + i}>
                        <button disabled={!p} onClick={() => select(p ?? null)}>
                          <span>
                            <i style={{ background: colors[tab] }} />
                            {r.country}
                            <time>{date}</time>
                          </span>
                          <b>{r.title}</b>
                        </button>
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {r.source}
                          <ArrowUpRight size={14} />
                        </a>
                      </article>
                    );
                  })}
                </div>
              </div>
            </Panel>
          )}
        </div>
        {filterActive && (!drawer || hidden.includes("search")) && (
          <button className="clear-map" onClick={() => reset(tab)}>
            {query || region || outbreakYear || "Timeline"} <X size={14} />
          </button>
        )}
        <button
          className="connection"
          title="Refresh data"
          onClick={() => refresh((n) => n + 1)}
        >
          <i className={status === "Connected" ? "online" : ""} />
          {status} · <Clock />
          <RotateCw size={13} />
        </button>
        {feed.error && (
          <button
            className="source-error"
            onClick={() => refresh((n) => n + 1)}
          >
            Couldn’t load data · Retry
          </button>
        )}
      </section>
    </main>
  );
}
