"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";

type Location = { country: string; region: string; lng: number; lat: number };
type EventLocation = { title: string; source: string; url: string; lng: number; lat: number; kind: string };
type Props = {
  locations: Location[];
  eventLocations?: EventLocation[];
  onEventSelect?: (event: EventLocation) => void;
  region: string;
  country: string | null;
  onCountrySelect: (country: string) => void;
};

const noEvents: EventLocation[] = [];

const views: Record<string, { center: [number, number]; zoom: number }> = {
  "All regions": { center: [19, 13], zoom: 2 },
  Americas: { center: [8, -76], zoom: 3 },
  "Europe & Central Asia": { center: [49, 30], zoom: 3 },
  "Sub-Saharan Africa": { center: [-5, 20], zoom: 3 },
  "East Asia & Pacific": { center: [22, 115], zoom: 3 },
  "South Asia": { center: [22, 78], zoom: 4 },
  "Middle East & North Africa": { center: [27, 35], zoom: 3 },
  Other: { center: [19, 13], zoom: 2 },
};

export default function AtlasMap({ locations, eventLocations = [], onEventSelect, region, country, onCountrySelect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.LayerGroup | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [tileError, setTileError] = useState(false);
  const handlersRef = useRef({ onEventSelect, onCountrySelect });
  handlersRef.current = { onEventSelect, onCountrySelect };
  if (eventLocations.length === 0 && eventLocations !== noEvents) eventLocations = noEvents;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: views["All regions"].center,
      zoom: views["All regions"].zoom,
      zoomControl: false,
      minZoom: 2,
      maxZoom: 12,
      worldCopyJump: false,
      preferCanvas: true,
    });
    L.control.zoom({ position: "topright" }).addTo(map);
    const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 12,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    });
    tiles.on("tileerror", () => setTileError(true));
    tiles.on("tileload", () => setTileError(false));
    tiles.addTo(map);
    mapRef.current = map;
    markersRef.current = L.layerGroup().addTo(map);
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(containerRef.current);
    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
      markersRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const markers = markersRef.current;
    if (!map || !markers) return;
    markers.clearLayers();
    locations.filter((location) => region === "All regions" || location.region === region).forEach((location) => {
      const selected = country === location.country;
      const marker = L.circleMarker([location.lat, location.lng], {
        radius: selected ? 11 : 8,
        color: "#fff3d4",
        weight: 2,
        fillColor: "#f6a26b",
        fillOpacity: 1,
        className: selected ? "atlas-point is-selected" : "atlas-point",
      });
      marker.bindTooltip(location.country, { direction: "top", offset: [0, -9], permanent: selected, className: "atlas-tooltip" });
      marker.on("click", () => handlersRef.current.onCountrySelect(location.country));
      marker.addTo(markers);
    });
    eventLocations.forEach((event) => {
      const marker = L.circleMarker([event.lat, event.lng], {
        radius: event.kind === "earthquake" ? 6 : 8,
        color: "#d8fbff",
        weight: 2,
        fillColor: event.kind === "earthquake" ? "#71d8ed" : "#f6d365",
        fillOpacity: .95,
        className: "atlas-event-point",
      });
      marker.bindTooltip(`${event.source}: ${event.title}`, { direction: "top", offset: [0, -8], className: "atlas-tooltip" });
      marker.on("click", () => handlersRef.current.onEventSelect?.(event));
      marker.addTo(markers);
    });
  }, [locations, eventLocations, region, country]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const focused = locations.find((location) => location.country === country);
    const center = focused ? ([focused.lat, focused.lng] as [number, number]) : views[region].center;
    const zoom = focused ? 4 : views[region].zoom;
    if (map.getZoom() === zoom && map.getCenter().distanceTo(center) < 1000) return;
    map.stop();
    map.setView(center, zoom, { animate: false });
  }, [locations, region, country]);

  return (
    <div className={`atlas-map atlas-map--${theme}`}>
      <div className="atlas-map__canvas" ref={containerRef} aria-label="Interactive map of sample report locations" />
      <div className="atlas-map__style" aria-label="Map style">
        <button type="button" className={theme === "dark" ? "active" : ""} onClick={() => setTheme("dark")} aria-pressed={theme === "dark"}>Dark</button>
        <button type="button" className={theme === "light" ? "active" : ""} onClick={() => setTheme("light")} aria-pressed={theme === "light"}>Light</button>
      </div>
      {tileError && <div className="atlas-map__error" role="status">Map tiles are unavailable. The geographic outline remains visible.</div>}
    </div>
  );
}
