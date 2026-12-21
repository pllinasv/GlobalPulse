"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Globe2,
  FlaskConical,
  ArrowUpRight,
  Search,
  X,
  Radio,
  Flame,
  Bug,
  ChevronDown,
  RotateCw,
} from "lucide-react";
import CountryHistory from "./CountryHistory";
import { locationName } from "./geography";
import BrandMark from "../BrandMark";
import Scenario from "../simulations/Scenario";
import WorldGame from "../simulations/WorldGame";
import type { Mode } from "../simulations/model";
import dynamic from "next/dynamic";
import Link from "next/link";
import { type Point, rankColor } from "./locations";
const NetworkMap = dynamic(() => import("./Network"), {
  ssr: false,
  loading: () => <div className="network">Loading atlas…</div>,
});
import { Maximize2, Minimize2, Play, Pause, ChevronRight } from "lucide-react";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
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
  items: {lat: number; lng: number; published: string; source: string; url: string;
    satellite: string; confidence: number; frp_mw: number}[];
};
const tabs = ["Outbreaks", "Life expectancy", "Events", "Hotspots"];
const colors = ["#a45b3c", "#607b55", "#b28b42", "#cf512e"];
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
export default function Preview() {
  const [lab, setLab] = useState(false);
  const [mode, setMode] = useState<Mode>("outbreak");
  const [retry, refresh] = useState(0);
  const health = useFeed<Reports>("/api/reports", retry);
  const events = useFeed<Events>("/api/events", retry);
  const [tab, setTab] = useState(0);
  const [outbreakYear, setOutbreakYear] = useState("");
  const [query, search] = useState("");
  const [region, filter] = useState("");
  const [focus, select] = useState<Point | null>(null);
  const fires = useFeed<Hotspots>("/api/hotspots", retry, tab === 3 && !lab);
  const feed = tab === 3 ? fires : tab === 2 ? events : health;
  const records = useMemo<Entry[]>(() => {
    if (tab === 3) {
      return (fires.data?.items ?? []).map((r) => ({
        ...r, country: locationName(r.lng, r.lat),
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
    if (!tab) return data.reports;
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
  }, [tab, health.data, events.data, fires.data]);
  const outbreakYears = useMemo(() =>
    Array.from(new Set((health.data?.reports ?? [])
      .map((report) => toDate(report.published).getUTCFullYear())
      .filter(Number.isFinite)))
      .sort((a, b) => b - a),
  [health.data]);
  const timelineRecords = useMemo(() =>
    tab === 0 && outbreakYear
      ? records.filter((record) => toDate(record.published).getUTCFullYear() === Number(outbreakYear))
      : records,
  [records, tab, outbreakYear]);
  const [drawer, open] = useState(false);
  const [expanded, expand] = useState(false);
  const [playing, play] = useState(false);
  const [step, seek] = useState<number | null>(null);
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (drawer) {
          open(false);
          select(null);
        } else expand(false);
      }
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [drawer]);
  const [clock, tick] = useState("");
  useEffect(() => {
    function update() {
      tick(new Date().toISOString().slice(11, 19) + " UTC");
    }
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);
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
    const timer = setTimeout(() => seek(index + 1), 450);
    return () => clearTimeout(timer);
  }, [index, last, playing]);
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
        focus.lat === r.lat &&
        focus.lng === r.lng),
  );
  const unavailable =
    tab === 3 ? fires.data?.status === "unavailable" : tab === 2
      ? Object.values(events.data?.status ?? {}).includes("unavailable")
      : Object.entries(health.data ?? {}).some(
          ([k, v]) =>
            v === "unavailable" &&
            (tab === 1 ? k === "indicator_status" : k !== "indicator_status"),
        );
  const ranked = useMemo(() => {
    const grouped = new Map<string, number>();
    for (const item of matches) grouped.set(item.country, (grouped.get(item.country) || 0) + 1);
    return Array.from(grouped).sort((a, b) => b[1] - a[1]);
  }, [matches]);
  const ranks = useMemo(() => ranked.map(([name]) => name), [ranked]);
  const top = ranked.slice(0, 6);
  const sources = Array.from(new Set(matches.map((m) => m.source)));
  const choose = useCallback((p: Point | null) => {
    select(p);
    open(!!p);
    play(false);
  }, []);
  function reset(t: number) {
    play(false);
    seek(null);
    open(false);
    select(null);
    filter("");
    setOutbreakYear("");
    search("");
    setTab(t);
  }
  function changeOutbreakYear(year: string) {
    setOutbreakYear(year);
    seek(null);
    play(false);
    select(null);
  }
  return (
    <main className="nova">
      <header className="nova-header">
        <strong>
          <BrandMark size={30} />
          GlobalPulse
        </strong>
        <nav>
          {[Globe2, FlaskConical].map((Icon, i) => (
            <button
              key={i}
              aria-pressed={lab === !!i}
              onClick={() => {
                play(false);
                setLab(!!i);
              }}
            >
              <Icon size={17} />
              {i ? "Simulations" : "Explorer"}
            </button>
          ))}
          <Link href="/dashboard">Dashboard</Link>
        </nav>
        <span>
          <Radio size={16} />
          {clock} ·
          {lab
            ? "Sandbox"
            : feed.error
              ? "Offline"
              : !feed.data
                ? "Connecting"
                : unavailable
                  ? "Partial data"
                  : "Connected"}
          {feed.error && !lab && <button className="status-retry" onClick={() => refresh((n) => n + 1)}>Retry</button>}
        </span>
      </header>
      {lab ? (
        <div className="lab">
          <div className="nova-modes">
            {[Bug, Flame].map((Icon, i) => (
              <button
                key={i}
                aria-pressed={(mode === "wildfire") === !!i}
                onClick={() => setMode(i ? "wildfire" : "outbreak")}
              >
                <Icon size={16} />
                {i ? "Forest fire" : "World outbreak"}
              </button>
            ))}
          </div>
          {mode === "outbreak" ? <WorldGame /> : <Scenario key={mode} mode={mode} />}
        </div>
      ) : (
        <div className="explore">
          <section className={expanded ? "sky expanded" : "sky"}>
            <NetworkMap
              tab={tab}
              items={matches}
              points={points}
              ranks={ranks}
              choose={choose}
            />
            {feed.error && !feed.data && <div className="source-error" role="alert">
              <strong>Couldn’t load source reports</strong>
              <p>Check that the data service is running, then try again.</p>
              <button onClick={() => refresh((n) => n + 1)}>Retry connection</button>
            </div>}
            <div className="layers">
              {tab === 0 && <label className="year-filter">
                <span>Year</span>
                <select aria-label="Outbreak notice year" value={outbreakYear} onChange={(e) => changeOutbreakYear(e.target.value)}>
                  <option value="">All years</option>
                  {outbreakYears.map((year) => <option key={year} value={year}>{year}</option>)}
                </select>
              </label>}
              {tabs.map((name, i) => (
                <button
                  key={i}
                  aria-pressed={tab === i}
                  onClick={() => reset(i)}
                >
                  {name}
                </button>
              ))}
              <button
                title={expanded ? "Show statistics" : "Expand map"}
                aria-label={expanded ? "Show statistics" : "Expand map"}
                onClick={() => expand(!expanded)}
              >
                {expanded ? <Minimize2 /> : <Maximize2 />}
              </button>
            </div>
            <div className="metrics">
              <h1>
                {["Outbreak notices", "Life expectancy", "World events", "Thermal hotspots"][tab]}
              </h1>
              <p>
                {dates.length
                  ? "[" +
                    (tab === 1
                      ? new Date(dates[0]).getUTCFullYear()
                      : formatDate(new Date(dates[0]).toISOString())) +
                    " — " +
                    (tab === 1
                      ? new Date(dates[index]).getUTCFullYear()
                      : formatDate(new Date(dates[index]).toISOString())) +
                    "]"
                  : feed.error
                    ? "Feed unavailable"
                    : unavailable ? "Source unavailable" : feed.data ? "No matching records" : "Loading…"}
              </p>
              {tab === 3 && fires.data && <p className="fire-note">
                {fires.data.status === "stale" && <strong>Saved data · {Math.floor((fires.data.age_seconds ?? 0) / 60)} min old. </strong>}
                Up to {fires.data.limit} by radiative power · confidence ≥80/100. A heat source can produce several detections.
              </p>}
              <div className="big">
                <small>
                  {["Total notices", "Country estimates", "Total events", "Detections shown"][tab]}
                </small>
                <b>
                  {feed.data ? matches.length.toLocaleString("en-US") : "—"}
                </b>
                <p>
                  {tab === 3 ? "NASA FIRMS · MODIS · 24 h" : <>{points.length} mapped · {sources.length}{" "}
                  {sources.length === 1 ? "source" : "sources"}</>}
                </p>
              </div>
              <small>
                {tab === 1
                  ? "Countries"
                  : tab === 0
                    ? "Top countries by notices"
                    : tab === 3 ? "Approximate locations" : "Locations by events"}
              </small>
              <div className="country-rank">
                {top.map(([name, total], i) => {
                  const r = matches.find((r) => r.country === name);
                  return (
                    <button
                      key={name}
                      onClick={() => {
                        const point = points.find((p) => p.country === name);
                        if (point) choose(point);
                        else {
                          open(true);
                          play(false);
                          search(name);
                        }
                      }}
                    >
                      <i style={{ background: rankColor(i) }} />
                      <span>{name}</span>
                      <b>
                        {tab === 1 ? r?.title.split(" ")[0] + " yr" : total}
                      </b>
                    </button>
                  );
                })}
              </div>
              <button
                className="records"
                onClick={() => {
                  open(true);
                  play(false);
                }}
              >
                <Search size={16} />
                Search records
                <ArrowUpRight size={16} />
              </button>
            </div>
            <div className="history">
              <div>
                {dates.length
                  ? index === last
                    ? "All records"
                    : tab === 3 ? "Detected through" : "Published through"
                  : "Publication timeline"}{" "}
                <b>
                  {dates.length
                    ? tab === 1
                      ? new Date(dates[index]).getUTCFullYear()
                      : formatDate(new Date(dates[index]).toISOString()) + (tab === 3 ? " " + new Date(dates[index]).toISOString().slice(11,16) + " UTC" : "")
                    : ""}
                </b>
              </div>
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
              <input
                aria-label="Publication timeline"
                type="range"
                min="0"
                max={last}
                disabled={!last}
                value={index}
                onChange={(e) => {
                  play(false);
                  seek(+e.target.value);
                  select(null);
                }}
              />
              <button
                aria-label="Latest"
                onClick={() => {
                  play(false);
                  seek(null);
                }}
              >
                <ChevronRight />
              </button>
            </div>
            {(query || region || outbreakYear) && (
              <button className="clear-map" onClick={() => reset(tab)}>
                {query || region || outbreakYear}
                <X size={14} />
              </button>
            )}
          </section>
          {drawer && (
            <>
              <button
                className="shade"
                aria-label="Dismiss"
                onClick={() => choose(null)}
              />
              <aside
                className="feed"
                onKeyDown={(e) => {
                  if (e.key === "Escape") choose(null);
                }}
              >
                <button
                  className="close-feed"
                  aria-label="Close feed"
                  onClick={() => choose(null)}
                >
                  <X />
                </button>
                <div className="feed-head">
                  <h2>
                    <Activity size={21} />
                    Activity feed
                  </h2>
                  <button
                    title="Refresh data"
                    aria-label="Refresh data"
                    onClick={() => {
                      select(null);
                      refresh((n) => n + 1);
                    }}
                  >
                    <RotateCw size={17} />
                  </button>
                </div>
                <nav>
                  {tabs.map((t, i) => (
                    <button
                      key={i}
                      aria-pressed={tab === i}
                      onClick={() => {
                        reset(i);
                        open(true);
                      }}
                    >
                      {t}
                    </button>
                  ))}
                </nav>
                <div className="query">
                  <Search size={17} />
                  <input
                    aria-label="Search"
                    autoFocus
                    placeholder={tab === 3 ? "Search location or satellite" : "Search countries, topics or sources"}
                    value={query}
                    onChange={(e) => {
                      select(null);
                      search(e.target.value);
                    }}
                  />
                  {query && (
                    <button
                      aria-label="Clear search"
                      onClick={() => {
                        select(null);
                        search("");
                      }}
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
                <div className="filterline">
                  {tab === 0 && <label className="year-filter">
                    <span>Year</span>
                    <select aria-label="Feed outbreak notice year" value={outbreakYear} onChange={(e) => changeOutbreakYear(e.target.value)}>
                      <option value="">All years</option>
                      {outbreakYears.map((year) => <option key={year} value={year}>{year}</option>)}
                    </select>
                  </label>}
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
                {tab === 3 && <small>NASA FIRMS · MODIS 24 h · {fires.data?.status}. Multiple pixels can belong to one fire. Country labels are approximate.</small>}
                {unavailable && <small>Some sources are unavailable.</small>}
                <div
                  className="stream"
                  key={tab + query + region + outbreakYear + focus?.country}
                >
                  {feed.error ? (
                    <p>Data service unavailable. Check that the backend is running, then retry.</p>
                  ) : !feed.data ? (
                    <p>Loading sources…</p>
                  ) : !list.length ? (
                    <p>
                      No results.{" "}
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
              </aside>
            </>
          )}
        </div>
      )}
    </main>
  );
}
