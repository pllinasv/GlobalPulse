"use client";
import Link from "next/link";
import { useState } from "react";
import type { Mode } from "./model";
import Scenario from "./Scenario";
export default function Simulations() {
  const [mode, setMode] = useState<Mode>("outbreak");
  return (
    <main className="lab">
      <header>
        <Link href="/">← Live map</Link>
        <strong>GlobalPulse</strong>
        <nav aria-label="Simulation">
          {(["outbreak", "wildfire"] as const).map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
            >
              {m === "outbreak" ? "Outbreak" : "Forest fire"}
            </button>
          ))}
        </nav>
      </header>
      <Scenario key={mode} mode={mode} />
    </main>
  );
}
