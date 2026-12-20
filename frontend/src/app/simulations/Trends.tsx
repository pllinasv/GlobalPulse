"use client";
import { useState } from "react";

type Frame = { active: number; finished: number };
type Series = { label: string; frames: Frame[] };
const colors = [
  "var(--accent)",
  "#ffb46e",
  "#7abbff",
  "#eb99fc",
  "#ff9292",
  "#f1e98f",
];

export default function Trends({
  series,
  fire,
}: {
  series: Series[];
  fire: boolean;
}) {
  const [total, setTotal] = useState(false);
  const [cursor, inspect] = useState<number | null>(null);
  const end = Math.max(1, ...series.map((s) => s.frames.length - 1));
  const turn = Math.min(cursor ?? series[0].frames.length - 1, end);
  const value = (f: Frame) => (total ? f.active + f.finished : f.active);
  const max = Math.max(...series.flatMap((s) => s.frames.map(value)));
  const ceiling = Math.max(10, Math.ceil(max / 10) * 10);
  const x = (t: number) => (100 * t) / end;
  const y = (f: Frame) => 100 - (100 * value(f)) / ceiling;
  const unit = fire ? "Hour" : "Day";
  const metric = total
    ? fire
      ? "Total cells affected"
      : "Total infected to date"
    : fire
      ? "Burning cells"
      : "Active infections";
  return (
    <section className="trend" aria-label="Scenario comparison">
      <div className="trend-head">
        <div><h3>{metric}</h3><span className="trend-subtitle">{unit} by {total ? "cumulative impact" : fire ? "active burning cells" : "active infections"}</span></div>
        <div>
          {["Active", "Cumulative"].map((name, i) => (
            <button
              key={name}
              aria-pressed={total === !!i}
              onClick={() => setTotal(!!i)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="trend-body">
        <div className="trend-scale">
          {[ceiling, Math.round(ceiling * .75), Math.round(ceiling * .5), Math.round(ceiling * .25), 0].map((n) => (
            <span key={n}>{n}</span>
          ))}
        </div>
        <div
          className="plot"
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") inspect(null);
          }}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            inspect(
              Math.max(
                0,
                Math.round(((e.clientX - box.left) * end) / box.width),
              ),
            );
          }}
        >
          <svg
            role="img"
            aria-label={metric + " by " + unit.toLowerCase()}
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
          >
            {[0, 25, 50, 75, 100].map((v) => (
              <path
                key={v}
                d={"M0 " + v + "H100"}
                vectorEffect="non-scaling-stroke"
                stroke="#71928f50"
                fill="none"
              />
            ))}
            {series.map(({ label, frames }, i) => (
              <polyline
                key={label}
                vectorEffect="non-scaling-stroke"
                fill="none"
                stroke={colors[i]}
                strokeWidth={i === 0 ? 3 : 2}
                strokeDasharray={i ? "5 3" : undefined}
                points={frames.map((f, t) => x(t) + "," + y(f)).join(" ")}
              />
            ))}
          </svg>
          <div className="hairline" style={{ left: x(turn) + "%" }} />
          {series.map(
            ({ frames, label }, i) =>
              frames[turn] && (
                <i
                  key={label}
                  style={{
                    left: x(turn) + "%",
                    top: y(frames[turn]) + "%",
                    background: colors[i],
                  }}
                />
              ),
          )}
          <input
            type="range"
            min={0}
            max={end}
            value={turn}
            aria-label="Inspect comparison"
            onChange={(e) => inspect(+e.target.value)}
          />
          <div className="trend-axis">
            <span>{unit} 0</span>
            <span>
              {unit} {end}
            </span>
          </div>
        </div>
      </div>
      <div className="trend-legend">
        <strong>
          {unit} {turn}
        </strong>
        {series.map(({ label, frames }, i) => (
          <span key={label}>
            <i style={{ background: colors[i], opacity: i ? .72 : 1 }} />
            {label} <b>{frames[turn] ? value(frames[turn]) : "—"}</b>
          </span>
        ))}
      </div>
      {series.length > 1 && <p>Solid line: selected run. Dashed lines: saved or default runs. “—” means that run had already ended before this time.</p>}
    </section>
  );
}
