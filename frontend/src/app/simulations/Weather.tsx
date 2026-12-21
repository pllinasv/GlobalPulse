"use client";

import { useEffect, useState } from "react";
import { CloudSun, Wind, Droplets, RotateCw } from "lucide-react";
import { api } from "../Session";
import type { Conditions } from "./model";

type Observation = { status: string; current: Conditions | null };

export default function Weather({ onApply }: { onApply: (value: Conditions) => void }) {
  const [data, setData] = useState<Observation>();
  const [refresh, reload] = useState(0);
  const [message, notify] = useState("");
  useEffect(() => {
    let active = true;
    function load() {
      api<Observation>("weather/lleida")
        .then((value) => { if (active) setData(value); })
        .catch(() => { if (active) setData({ status: "unavailable", current: null }); });
    }
    load();
    const timer = setInterval(load, 60_000);
    return () => { active = false; clearInterval(timer); };
  }, [refresh]);
  const c = data?.current;
  const stamp = c && new Date(c.published).toLocaleString("en-GB", {
    timeZone: "Europe/Madrid", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
  const live = data?.status === "live";
  return (
    <section className="weather-strip" aria-label="Lleida weather">
      <div>
        <strong>Lleida · {stamp || (data ? "Weather unavailable" : "Loading weather…")}</strong>
        <small><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>
          {c && !live ? " · Last saved conditions" : " · Local time"}</small>
      </div>
      {c && <>
        <span><CloudSun size={18}/>{c.temperature_c} °C</span>
        <span><Droplets size={18}/>{c.humidity_pct}% RH · {c.precipitation_mm} mm</span>
        <span><Wind size={18}/>{c.wind_kmh} km/h from {c.wind_from_deg}°</span>
        <button onClick={() => {
          onApply(c);
          notify("Applied " + stamp + " conditions. Dryness and wind updated. Timeline reset.");
        }}>{live ? "Use current weather" : "Use saved weather"}</button>
      </>}
      <button aria-label="Refresh weather" title="Refresh weather" onClick={() => { notify(""); reload(refresh + 1); }}><RotateCw size={15}/></button>
      <small role="status">{message}</small>
    </section>
  );
}
