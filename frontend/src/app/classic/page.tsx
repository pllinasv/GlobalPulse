"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";

const AtlasMap = dynamic(() => import("../AtlasMap"), { ssr: false });
type Region = "All regions" | "Americas" | "Europe & Central Asia" | "Sub-Saharan Africa" | "East Asia & Pacific" | "South Asia" | "Middle East & North Africa" | "Other";
type Country = { code: string; name: string; region: Exclude<Region, "All regions">; lat: number; lng: number };
type Report = { id: string; title: string; url: string; source: string; published: string; activity_status?: "listed_by_source" | "listed_by_multiple_sources" | "unknown"; status_checked?: string | null; corroborated_by?: string; corroborating_url?: string; country: string; code: string; region: Exclude<Region, "All regions">; lat: number; lng: number };
type Indicator = { code: string; country: string; region: Exclude<Region, "All regions">; value: number; year: string; url: string };
type WorldEvent = { id: string; title: string; url: string; source: string; published?: string; country?: string; kind: string; magnitude?: number; alert_level?: string; lat?: number; lng?: number; attribution: string };
type WorldEvents = { news: WorldEvent[]; disasters: WorldEvent[]; earthquakes: WorldEvent[]; status: Record<string, string> };
type Response = { indicators: Indicator[]; status: "live" | "partial" | "needs_configuration"; country_status?: "live" | "unavailable"; indicator_status?: "live" | "unavailable"; report_status?: "live" | "unavailable"; cdc_status?: "live" | "unavailable"; countries: Country[]; reports: Report[]; message?: string };
const regions: Region[] = ["All regions", "Americas", "Europe & Central Asia", "Sub-Saharan Africa", "East Asia & Pacific", "South Asia", "Middle East & North Africa"];

export default function Home() {
  const [region, setRegion] = useState<Region>("All regions");
  const [country, setCountry] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showInfo, setShowInfo] = useState(false);
  const [activePanel, setActivePanel] = useState<"notices" | "indicators" | "world">("notices");
  const [data, setData] = useState<Response | null>(null);
  const [worldEvents, setWorldEvents] = useState<WorldEvents | null>(null);
  const [selectedWorldEvent, setSelectedWorldEvent] = useState<WorldEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/reports", { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error("The report service is temporarily unavailable.");
      return response.json() as Promise<Response>;
    }).then(setData).catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/events", { signal: controller.signal }).then((response) => {
      if (!response.ok) throw new Error("World events are temporarily unavailable.");
      return response.json() as Promise<WorldEvents>;
    }).then(setWorldEvents).catch(() => undefined);
    return () => controller.abort();
  }, []);
  const selectCountry = useCallback((next: string) => setCountry((current) => current === next ? null : next), []);
  const visibleReports = useMemo(() => (data?.reports ?? []).filter((report) => {
    const text = `${report.country} ${report.region} ${report.source} ${report.title}`.toLowerCase();
    return (region === "All regions" || report.region === region) && text.includes(query.trim().toLowerCase());
  }), [data, region, query]);
  const selectedReports = data?.reports.filter((report) => report.country === country) ?? [];
  const visibleIndicators = (data?.indicators ?? []).filter((item) => (region === "All regions" || item.region === region) && `${item.country} life expectancy`.toLowerCase().includes(query.trim().toLowerCase()));
  const mapLocations = useMemo(() => {
    const noticeCountries = new Set((data?.reports ?? []).map((report) => report.country));
    return (data?.countries ?? []).filter((item) => noticeCountries.has(item.name))
      .map((item) => ({ country: item.name, region: item.region, lat: item.lat, lng: item.lng }));
  }, [data]);
  const mapEventLocations = useMemo(() => [...(worldEvents?.disasters ?? []), ...(worldEvents?.earthquakes ?? [])]
    .filter((event): event is WorldEvent & { lat: number; lng: number } => typeof event.lat === "number" && typeof event.lng === "number")
    .map((event) => ({ title: event.title, source: event.source, url: event.url, kind: event.kind, lat: event.lat, lng: event.lng })), [worldEvents]);
  const selectWorldEvent = useCallback((event: { title: string; source: string; url: string; kind: string; lat: number; lng: number }) => {
    const match = [...(worldEvents?.disasters ?? []), ...(worldEvents?.earthquakes ?? [])].find((item) => item.url === event.url);
    setSelectedWorldEvent(match ?? { ...event, id: event.url, attribution: event.source });
  }, [worldEvents]);

  return <main className="observatory">
    <div className="map-stage"><AtlasMap locations={mapLocations} eventLocations={activePanel === "world" ? mapEventLocations : []} onEventSelect={selectWorldEvent} region={region} country={country} onCountrySelect={selectCountry} /></div>
    <div className="stage-vignette" aria-hidden="true" />
    <header className="masthead"><div className="identity"><span className="identity-pulse" aria-hidden="true"><svg viewBox="0 0 34 34" fill="none" stroke="currentColor" strokeWidth="2.3"><path d="M2 18h8l4-9 5 17 4-8h9" /></svg></span><strong>GlobalPulse</strong></div><span className="header-caption">Explore health reports by place</span><a className="sim-link" href="/simulations">Simulations</a><button type="button" className="about-button" onClick={() => setShowInfo(true)}>About</button></header>
    <nav className="region-rail" aria-label="Explore by region">{regions.map((item) => <button key={item} type="button" className={`region-option ${region === item ? "is-active" : ""}`} onClick={() => { setRegion(item); setCountry(null); }} aria-pressed={region === item}>{item === "All regions" ? "World" : item}</button>)}</nav>
    {country && <section className="report-detail" aria-label={`${country} outbreak notices`}><button type="button" className="detail-close" onClick={() => setCountry(null)} aria-label="Close outbreak notice preview">×</button><div className="detail-eyebrow">{country}</div>{selectedReports.length ? <><h1>{selectedReports[0].title}</h1><p>{selectedReports[0].source} · {new Date(selectedReports[0].published).toLocaleDateString()}</p><p className="activity-status">{selectedReports[0].activity_status === "listed_by_multiple_sources" ? `Also listed by ${selectedReports[0].corroborated_by} · checked ${new Date(selectedReports[0].status_checked ?? "").toLocaleDateString()}` : selectedReports[0].activity_status === "listed_by_source" ? `Currently listed by ${selectedReports[0].source} · checked ${new Date(selectedReports[0].status_checked ?? "").toLocaleDateString()}` : "Status not confirmed by the source feed"}</p>{selectedReports[0].corroborating_url && <a className="detail-link" href={selectedReports[0].corroborating_url} target="_blank" rel="noopener noreferrer">View corroborating CDC notice ↗</a>}<a className="detail-link" href={selectedReports[0].url} target="_blank" rel="noopener noreferrer">Read notice ↗</a><div className="detail-disclaimer">Official source notice · Read the source for event details</div></> : <><h1>No outbreak notices found</h1><p>There are no WHO or CDC notices matched to {country} in the current feeds.</p></>}</section>}
    {selectedWorldEvent && activePanel === "world" && <section className="report-detail" aria-label="World event details"><button type="button" className="detail-close" onClick={() => setSelectedWorldEvent(null)} aria-label="Close event details">×</button><div className="detail-eyebrow">{selectedWorldEvent.source} · {selectedWorldEvent.kind === "earthquake" ? "Earthquake" : "Disaster alert"}</div><h1>{selectedWorldEvent.title}</h1><p>{selectedWorldEvent.country || "Location shown on map"}{selectedWorldEvent.published ? ` · ${new Date(selectedWorldEvent.published).toLocaleString()}` : ""}</p>{typeof selectedWorldEvent.magnitude === "number" && <p className="activity-status">Magnitude {selectedWorldEvent.magnitude.toFixed(1)}</p>}<a className="detail-link" href={selectedWorldEvent.url} target="_blank" rel="noopener noreferrer">Open source details ↗</a><div className="detail-disclaimer">Source event data · Check the linked agency for updated details</div></section>}
    <section className="reports-dock" aria-labelledby="reports-title"><div className="dock-top"><div className="dock-heading"><h2 id="reports-title">{activePanel === "notices" ? "Outbreak notices" : activePanel === "indicators" ? "Health indicators" : "World events"} <span>{activePanel === "notices" ? visibleReports.length : activePanel === "indicators" ? visibleIndicators.length : (worldEvents?.news.length ?? 0) + (worldEvents?.disasters.length ?? 0) + (worldEvents?.earthquakes.length ?? 0)}</span></h2><p>{activePanel === "notices" ? "WHO and CDC reports · source dates shown" : activePanel === "indicators" ? "Historical life expectancy at birth · World Bank" : "Global news, disaster alerts, and significant earthquakes"}</p></div><div className="dock-controls"><div className="dock-tabs" role="tablist" aria-label="Map data"><button role="tab" aria-selected={activePanel === "notices"} className={activePanel === "notices" ? "active" : ""} onClick={() => setActivePanel("notices")}>Outbreaks</button><button role="tab" aria-selected={activePanel === "indicators"} className={activePanel === "indicators" ? "active" : ""} onClick={() => setActivePanel("indicators")}>Health indicators</button><button role="tab" aria-selected={activePanel === "world"} className={activePanel === "world" ? "active" : ""} onClick={() => setActivePanel("world")}>World events</button></div><label className="dock-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10" cy="10" r="6" /><path d="m15 15 6 6" /></svg><span className="sr-only">Search data</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search places or sources" /></label></div></div>
    <div className="reports-list">{activePanel === "world" ? worldEvents ? [...worldEvents.disasters, ...worldEvents.earthquakes, ...worldEvents.news].filter((event) => `${event.title} ${event.country ?? ""} ${event.source}`.toLowerCase().includes(query.trim().toLowerCase())).map((event) => <a key={event.id} className="report-row indicator-row" href={event.url} target="_blank" rel="noopener noreferrer"><span className="row-place">{event.kind === "earthquake" && event.magnitude ? `M${event.magnitude.toFixed(1)} earthquake` : event.country || event.attribution}</span><span className="row-title">{event.title}</span><span className="row-category">{event.source} · {event.published ? new Date(event.published).toLocaleString() : "time unavailable"} · source report</span><span className="row-arrow" aria-hidden="true">↗</span></a>) : <div className="reports-empty">Loading global events…</div> : error ? <div className="reports-empty" role="status">{error}</div> : !data ? <div className="reports-empty" role="status">Loading country and report data…</div> : data.country_status === "unavailable" ? <div className="reports-empty" role="status">Using offline country locations; live country data is unavailable.</div> : activePanel === "indicators" ? (visibleIndicators.length ? visibleIndicators.map((item) => <a key={item.code} className="report-row indicator-row" href={item.url} target="_blank" rel="noopener noreferrer"><span className="row-place">{item.country}</span><span className="row-title">Life expectancy at birth: {item.value} years</span><span className="row-category">World Bank · {item.year} · historical estimate</span><span className="row-arrow" aria-hidden="true">↗</span></a>) : <div className="reports-empty">{data.indicator_status === "unavailable" ? "World Bank indicators are temporarily unavailable." : "No matching indicators."}</div>) : visibleReports.length ? visibleReports.map((report) => <button key={report.id} type="button" className={`report-row ${country === report.country ? "is-focused" : ""}`} onClick={() => selectCountry(report.country)} aria-pressed={country === report.country}><span className="row-place">{report.country}</span><span className="row-title">{report.title}</span><span className="row-category">{report.source} · {new Date(report.published).toLocaleDateString()} · {report.activity_status === "listed_by_multiple_sources" ? "Also listed by CDC" : report.activity_status === "listed_by_source" ? "Currently listed" : "Status unconfirmed"}</span><span className="row-arrow" aria-hidden="true">↗</span></button>) : <div className="reports-empty">{data.report_status === "unavailable" ? "Outbreak notice feeds are temporarily unavailable." : "No matching outbreak notices. Try another place or source."}</div>}</div><div className="dock-foot">Outbreak notices, media coverage, and hazard detections are separate data types. <span>Map © OpenStreetMap contributors</span></div></section>
    {showInfo && <div className="info-backdrop" onClick={() => setShowInfo(false)}><section className="info-sheet" role="dialog" aria-modal="true" aria-label="About GlobalPulse" onClick={(event) => event.stopPropagation()}><button type="button" className="info-close" onClick={() => setShowInfo(false)} aria-label="Close information">×</button><h2>About GlobalPulse</h2><p>Explore health indicators and official outbreak notices in their geographic context.</p><p>Country locations and life expectancy indicators come from the World Bank. Outbreak notice titles, dates, and links come from WHO Disease Outbreak News. These sources provide reference and reporting data, not verified real-time case counts.</p></section></div>}
  </main>;
}
