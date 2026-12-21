"use client";

import { useEffect, useMemo, useState } from "react";
import {
  applyConditions,
  demos,
  defaults,
  simulate,
  limit,
  type Mode,
  type Settings,
} from "./model";
import Weather from "./Weather";
import Trends from "./Trends";
import Island from "./Island";
import "./sim.css";

type Run = { settings: Settings; turn: number; id: number };
function results({ settings, turn }: Run, frames: ReturnType<typeof simulate>) {
  const frame = frames[turn];
  return [
    turn,
    ...Object.values(settings),
    frame.active + frame.finished,
    Math.max(...frames.slice(0, turn + 1).map((f) => f.active)),
  ];
}
export default function Scenario({ mode }: { mode: Mode }) {
  const fire = mode === "wildfire";
  const unit = fire ? "Hour" : "Day";
  const key = "globalpulse:v1:" + mode;
  const [settings, setSettings] = useState<Settings>(defaults[mode]);
  const [turn, setTurn] = useState(0);
  const [playing, play] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [saved, setSaved] = useState<Run[]>([]);
  const [error, setError] = useState("");
  const frames = useMemo(() => simulate(mode, settings), [mode, settings]);
  const end = frames.length - 1;
  const frame = frames[turn];
  const done = turn === end;
  const labels = fire
    ? ["Unburned", "Burning", "Burned"]
    : ["Susceptible", "Infected", "Recovered"];
  useEffect(() => {
    try {
      const list = JSON.parse(localStorage.getItem(key) ?? "[]");
      if (!Array.isArray(list)) throw Error();
      setSaved(
        list
          .slice(0, 4)
          .map((run) => {
            const old = run?.settings;
            if (fire && old && Object.hasOwn(old, "Eastward wind")) {
              return { ...run, settings: {
                Dryness: old.Dryness, "Wind strength": old["Eastward wind"], "Wind from": 270,
                "Uphill slope": old["Uphill slope"], Suppression: old.Suppression,
              }};
            }
            return run;
          })
          .filter(
            (run) =>
              run?.settings &&
              Number.isSafeInteger(run.id) &&
              Object.keys(run.settings).join() ===
                Object.keys(defaults[mode]).join() &&
              Object.keys(defaults[mode]).every(
                (k) =>
                  Number.isInteger(run.settings[k]) &&
                  (k === "Recovery time"
                    ? run.settings[k] >= 1 && run.settings[k] <= 12
                    : run.settings[k] >= 0 && run.settings[k] <= (k === "Wind from" ? 359 : 100)),
              ) &&
              Number.isInteger(run.turn) &&
              run.turn >= 0 &&
              run.turn < simulate(mode, run.settings).length,
          ),
      );
    } catch {
      setError("Saved runs could not be read. Check browser storage.");
    }
  }, [key, mode, fire]);
  useEffect(() => {
    if (!playing || done) return;
    const timer = setTimeout(() => {
      setTurn(turn + 1);
      if (turn + 1 === end) play(false);
    }, 480 / speed);
    return () => clearTimeout(timer);
  }, [playing, turn, end, done, speed]);
  function seek(value: number) {
    play(false);
    setTurn(value);
  }
  function persist(list: Run[]) {
    try {
      localStorage.setItem(key, JSON.stringify(list));
      setSaved(list);
      setError("");
    } catch {
      setError("Could not update saved runs. Check browser storage.");
    }
  }
  const [beforeDemo, restore] = useState<Run | null>(null);
  const [demo, setDemo] = useState("");
  const options = demos(mode);
  const baseline = useMemo(() => simulate(mode, defaults[mode]), [mode]);
  const snapshots = useMemo(
    () =>
      saved.map((run) => {
        const history = simulate(mode, run.settings).slice(0, run.turn + 1);
        return { history, values: results(run, history) };
      }),
    [saved, mode],
  );
  const demoFrames = useMemo(() => demo ? simulate(mode, settings) : null, [demo, mode, settings]);
  const displayTurn = demoFrames ? demoFrames.length - 1 : turn;
  const comparisonSeries = [
    { label: demo || "Current run", frames: (demoFrames ?? frames).slice(0, displayTurn + 1) },
    ...(beforeDemo ? [{ label: "Default run", frames: baseline.slice(0, displayTurn + 1) }] : []),
    ...snapshots.map((snapshot, i) => ({ label: "Saved run " + (saved.length - i), frames: snapshot.history })),
  ];
  const current = { settings, turn, id: 0 };
  const rows = [
    unit,
    ...Object.keys(settings),
    fire ? "Total affected cells" : "Total infected to date",
    fire ? "Peak burning" : "Peak infected",
  ];
  const columns = [results(current, frames), ...snapshots.map((s) => s.values)];
  return (
    <section>
      <div className="lab-title">
        <div>
          <h1>{fire ? "Forest fire" : "Outbreak"} simulator</h1>
          <p>
            {fire ? (
              <>
                Lleida city map: streets, the Segre, parks and Seu Vella from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors (ODbL)</a>. Vegetation and fire spread are synthetic teaching models, not real risk data or emergency guidance.
              </>
            ) : (
              "Fictional island · Educational model only. No real data, forecasts or emergency guidance."
            )}
          </p>
        </div>
        <button
          className="save-scenario"
          title={saved.length >= 4 ? "Remove a saved scenario to save another" : undefined}
          style={saved.length >= 4 ? {
            opacity: 1,
            color: "#293a31",
            background: "#e7e5dc",
            borderColor: "#c2bfb4",
            WebkitTextFillColor: "#293a31",
          } : undefined}
          onClick={() => {
            play(false);
            persist([{ ...current, id: Date.now() }, ...saved]);
          }}
          disabled={saved.length >= 4}
        >
          Save scenario
        </button>
      </div>
      {fire && <Weather onApply={(conditions) => {
        seek(0);
        restore(null);
        setDemo("");
        setSettings(applyConditions(settings, conditions));
      }} />}
      <div className="demo-controls">
        <label>
          Preset demonstration
          <select
            aria-label="Demo scenario"
            value={demo}
            onChange={(e) => {
              const preset = options.find(
                (item) => item.name === e.target.value,
              );
              if (!preset) {
                if (beforeDemo) {
                  setSettings(beforeDemo.settings);
                  seek(beforeDemo.turn);
                }
                restore(null);
                setDemo("");
                return;
              }
              if (!beforeDemo) restore(current);
              setDemo(preset.name);
              setSettings(preset.settings);
              seek(Math.min(20, simulate(mode, preset.settings).length - 1));
            }}
          >
            <option value="">
              {beforeDemo ? "Return to my run" : "Choose a demo"}
            </option>
            {options.map((o) => (
              <option key={o.name}>{o.name}</option>
            ))}
          </select>
        </label>
        <a href="#compare">Compare the preset ↓</a>
      </div>
      {beforeDemo && (
        <p className="demo-info">
          {demo} ·{" "}
          {Object.entries(settings)
            .filter(([k, v]) => v !== (defaults[mode] as Settings)[k])
            .map(
              ([k, v]) =>
                k +
                " changed from " +
                (defaults[mode] as Settings)[k] +
                " to " +
                v +
                (k === "Recovery time" ? " days" : "%"),
            )
            .join(", ")}
          . This preset changes the settings, then shows the comparison at {unit.toLowerCase()} {displayTurn}. Return to your saved setup with the menu above.
        </p>
      )}
      <div className="workspace">
        <div className="field">
          <div className="island">
            <Island cells={frame.cells} fire={fire} />
          </div>
          <div className="transport">
            <div>
              <strong>
                {unit} {turn}
              </strong>
              <span>
                {done
                  ? frame.active === 0
                    ? "Spread ended"
                    : "Time limit reached"
                  : playing
                    ? "Running"
                    : turn
                      ? "Paused"
                      : "Ready"}
              </span>
            </div>
            <input
              aria-label="Timeline"
              type="range"
              min={0}
              max={end}
              value={turn}
              onChange={(e) => seek(+e.target.value)}
            />
            <div>
              <button
                className="primary"
                onClick={() => {
                  if (done) setTurn(0);
                  play(!playing);
                }}
              >
                {playing ? "Ⅱ Pause" : done ? "↻ Replay" : "▶ Run"}
              </button>
              <button disabled={done} onClick={() => seek(turn + 1)}>
                Step
              </button>
              <button onClick={() => seek(0)}>Reset</button>
              <select
                aria-label="Playback speed"
                value={speed}
                onChange={(e) => setSpeed(+e.target.value)}
              >
                {[1, 2, 4].map((n) => (
                  <option key={n} value={n}>
                    {n}×
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
        <aside>
          <h2>{fire ? "Forest cells" : "Population"}</h2>
          <dl>
            {labels.map((label, i) => (
              <div key={label}>
                <dt>
                  <i
                    style={{
                      background: [
                        "#83b365",
                        fire ? "#ff602e" : "#ff7169",
                        fire ? "#b78380" : "#53c7dc",
                      ][i],
                    }}
                  />
                  {label}
                </dt>
                <dd>{[frame.untouched, frame.active, frame.finished][i]}</dd>
              </div>
            ))}
          </dl>
          <h2>Scenario settings</h2>
          <p>Changing a setting restarts the timeline.</p>
          {Object.entries(settings).map(([name, value]) => {
            const days = name === "Recovery time";
            const bearing = name === "Wind from";
            return (
              <label key={name}>
                {name}
                <output>
                  {value}
                  {days ? " days" : bearing ? "°" : "%"}
                </output>
                <input
                  aria-label={name}
                  type="range"
                  min={days ? 1 : 0}
                  max={days ? 12 : bearing ? 359 : 100}
                  step={days || bearing || fire ? 1 : 5}
                  value={value}
                  onChange={(e) => {
                    seek(0);
                    setDemo("");
                    restore(null);
                    setSettings({ ...settings, [name]: +e.target.value });
                  }}
                />
              </label>
            );
          })}
          <details>
            <summary>How the model works</summary>
            <p>
              {fire ? "Four" : "Five"} cells start active. Each turn, active cells can affect their
              eight nearest neighbors. Water blocks spread. The same settings
              repeat the same random draws.
            </p>
            <p>
              {fire
                ? "Each cell burns for three hours. Dry fuel raises spread, suppression reduces it, wind blows from the selected compass bearing (0° north, 90° east) and slope favors higher ground (lighter greens). Burned cells stay empty. Applying weather estimates dryness from humidity, temperature and precipitation. Wind strength reaches 100% at 50 km/h."
                : "Each land cell represents one person. Transmission increases the chance of infection and contact reduction lowers it. After the recovery period, people stay immune. Houses and trees are decorative."}
            </p>
            <p>
              Runs stop after {limit} {unit.toLowerCase()}s or when no active
              cells remain. Terrain and weather stay fixed throughout a run.
            </p>
          </details>
        </aside>
      </div>
      <div className="compare" id="compare">
        <h2>Compare scenarios</h2>
        <p aria-live="polite">
          {saved.length} of 4 saved in this browser.{" "}
          {saved.length === 4
            ? "Remove a run to save another."
            : "Save a snapshot, then change settings to compare outcomes at the same time."}
        </p>
        <Trends fire={fire} series={comparisonSeries} />
        {error && <p role="alert">{error}</p>}
        {saved.length > 0 && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Measure</th>
                  <th>Current</th>
                  {saved.map((run, i) => (
                    <th key={run.id}>Run {saved.length - i}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((name, i) => (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    {columns.map((col, j) => (
                      <td key={j}>
                        {col[i]}
                        {settings[name] !== undefined &&
                        name !== "Recovery time"
                          ? name === "Wind from" ? "°" : "%"
                          : ""}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td colSpan={2} />
                  {saved.map((run) => (
                    <td key={run.id}>
                      <div className="compare-actions">
                        <button
                          onClick={() => {
                            setDemo("");
                            restore(null);
                            setSettings(run.settings);
                            seek(run.turn);
                          }}
                        >
                          Load
                        </button>
                        <button
                          onClick={() =>
                            persist(saved.filter((r) => r.id !== run.id))
                          }
                        >
                          Remove
                        </button>
                      </div>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
