"use client";

import dynamic from "next/dynamic";
import { useCallback, useMemo, useState } from "react";

const AtlasMap = dynamic(() => import("./AtlasMap"), { ssr: false });

type Region = "All regions" | "Americas" | "Europe" | "Africa" | "Asia Pacific";
type Report = { country: string; code: string; region: Exclude<Region, "All regions">; title: string; summary: string; category: string; lng: number; lat: number };

const reports: Report[] = [
  { country: "United States", code: "US", region: "Americas", title: "Community health overview", summary: "An example of how a country-level health report could appear in the feed.", category: "Health systems", lng: -98.58, lat: 39.83 },
  { country: "Brazil", code: "BR", region: "Americas", title: "Regional monitoring update", summary: "Sample content showing a report summary and its geographic context.", category: "Monitoring", lng: -51.93, lat: -14.24 },
  { country: "Spain", code: "ES", region: "Europe", title: "Public health briefing", summary: "A placeholder for a sourced briefing with a publication date and link.", category: "Public health", lng: -3.7, lat: 40.42 },
  { country: "Nigeria", code: "NG", region: "Africa", title: "Care access snapshot", summary: "A sample report card for exploring future country and topic filters.", category: "Health systems", lng: 8.68, lat: 9.08 },
  { country: "India", code: "IN", region: "Asia Pacific", title: "Health response notes", summary: "Illustrative content for the report feed before data integration.", category: "Response", lng: 78.96, lat: 20.59 },
  { country: "Japan", code: "JP", region: "Asia Pacific", title: "Preparedness overview", summary: "An example of a concise report preview with clear source labeling.", category: "Preparedness", lng: 138.25, lat: 36.2 },
];
const regions: Region[] = ["All regions", "Americas", "Europe", "Africa", "Asia Pacific"];

export default function Home() {
  const [region, setRegion] = useState<Region>("All regions");
  const [country, setCountry] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showInfo, setShowInfo] = useState(false);
  const selectCountry = useCallback((next: string) => setCountry((current) => current === next ? null : next), []);
  const visibleReports = useMemo(() => reports.filter((report) => {
    const text = `${report.country} ${report.region} ${report.category} ${report.title}`.toLowerCase();
    return (region === "All regions" || report.region === region) && text.includes(query.trim().toLowerCase());
  }), [region, query]);
  const selected = reports.find((report) => report.country === country);

  return <main className="observatory">
    <div className="map-stage"><AtlasMap locations={reports} region={region} country={country} onCountrySelect={selectCountry} /></div>
    <div className="stage-vignette" aria-hidden="true" />
    <header className="masthead">
      <div className="identity"><span className="identity-pulse" aria-hidden="true"><svg viewBox="0 0 34 34" fill="none" stroke="currentColor" strokeWidth="2.3"><path d="M2 18h8l4-9 5 17 4-8h9" /></svg></span><strong>GlobalPulse</strong></div>
      <span className="header-caption">Explore health reports by place</span>
      <button type="button" className="about-button" onClick={() => setShowInfo(true)}>About</button>
    </header>

    <nav className="region-rail" aria-label="Explore by region">
      {regions.map((item) => <button key={item} type="button" className={`region-option ${region === item ? "is-active" : ""}`} onClick={() => { setRegion(item); setCountry(null); }} aria-pressed={region === item}>{item === "All regions" ? "World" : item}</button>)}
    </nav>

    {selected && <section className="report-detail" aria-label={`${selected.country} report preview`}>
      <button type="button" className="detail-close" onClick={() => setCountry(null)} aria-label="Close report preview">×</button>
      <div className="detail-eyebrow">{selected.country} · {selected.category}</div>
      <h1>{selected.title}</h1>
      <p>{selected.summary}</p>
      <div className="detail-disclaimer">Illustrative report · No source or publication date available</div>
    </section>}

    <section className="reports-dock" aria-labelledby="reports-title">
      <div className="dock-top">
        <div className="dock-heading"><h2 id="reports-title">Reports <span>{visibleReports.length}</span></h2><p>Sample entries for exploring the map</p></div>
        <label className="dock-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10" cy="10" r="6" /><path d="m15 15 6 6" /></svg><span className="sr-only">Search sample reports</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search places or topics" /></label>
      </div>
      <div className="reports-list">{visibleReports.length ? visibleReports.map((report) => <button key={report.code} type="button" className={`report-row ${country === report.country ? "is-focused" : ""}`} onClick={() => selectCountry(report.country)} aria-pressed={country === report.country}><span className="row-place">{report.country}</span><span className="row-title">{report.title}</span><span className="row-category">{report.category}</span><span className="row-arrow" aria-hidden="true">↗</span></button>) : <div className="reports-empty">No matching reports. Try another place or topic.</div>}</div>
      <div className="dock-foot">These reports are illustrative examples, not current events or verified case counts. <span>Map © OpenStreetMap contributors</span></div>
    </section>

    {showInfo && <div className="info-backdrop" onClick={() => setShowInfo(false)}><section className="info-sheet" role="dialog" aria-modal="true" aria-label="About GlobalPulse" onClick={(event) => event.stopPropagation()}><button type="button" className="info-close" onClick={() => setShowInfo(false)} aria-label="Close information">×</button><h2>About GlobalPulse</h2><p>Explore health and humanitarian reporting in its geographic context.</p><p>This is an interactive preview. Map geography comes from OpenStreetMap. The reports shown here are illustrative examples, not current events or verified case counts.</p><p>Future reports will include source attribution and publication dates.</p></section></div>}
  </main>;
}
