"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";

type Location = { country: string; region: string; lng: number; lat: number };
type Props = {
  locations: Location[];
  region: string;
  country: string | null;
  onCountrySelect: (country: string) => void;
};

const views: Record<string, { center: [number, number]; zoom: number }> = {
  "All regions": { center: [19, 13], zoom: 2 },
  Americas: { center: [8, -76], zoom: 3 },
  Europe: { center: [49, 13], zoom: 4 },
  Africa: { center: [3, 19], zoom: 3 },
  "Asia Pacific": { center: [22, 105], zoom: 3 },
};

export default function AtlasMap({ locations, region, country, onCountrySelect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.LayerGroup | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: views["All regions"].center,
      zoom: views["All regions"].zoom,
      zoomControl: false,
      minZoom: 2,
      maxZoom: 12,
      worldCopyJump: false,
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
      marker.on("click", () => onCountrySelect(location.country));
      marker.addTo(markers);
    });
    const focused = locations.find((location) => location.country === country);
    if (focused) map.flyTo([focused.lat, focused.lng], 4, { duration: .9 });
    else map.flyTo(views[region].center, views[region].zoom, { duration: .9 });
  }, [locations, region, country, onCountrySelect]);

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
