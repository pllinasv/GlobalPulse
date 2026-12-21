"use client";
import Link from "next/link";
import { useState, useEffect } from "react";
import type { Mode } from "./model";
import Scenario from "./Scenario";
import WorldGame from "./WorldGame";
import BrandMark from "../BrandMark";
export default function Simulations() {
  const [mode, setMode] = useState<Mode>("outbreak");
  useEffect(() => {
    if (new URLSearchParams(location.search).get("mode") === "wildfire")
      setMode("wildfire");
  }, []);
  return (
    <main className="lab">
      <header>
        <Link href="/">← Live map</Link>
        <strong>
          <BrandMark size={24} /> GlobalPulse
        </strong>
        <nav aria-label="Simulation">
          {(["outbreak", "wildfire"] as const).map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
            >
              {m === "outbreak" ? "World outbreak" : "Forest fire"}
            </button>
          ))}
        </nav>
      </header>
      {mode === "outbreak" ? (
        <WorldGame />
      ) : (
        <Scenario key={mode} mode={mode} />
      )}
    </main>
  );
}
