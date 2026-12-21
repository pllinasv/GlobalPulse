import { useState, useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { api } from "../Session";
import {
  csv,
  fields,
  eventId,
  watched,
  unseen,
  type Notice,
  type Watch,
} from "./analysis";

type Country = { name: string; code: string };
type Sample = { year: string; value: number };
export function Comparison({ countries }: { countries: Country[] }) {
  const [codes, choose] = useState(["ESP", "USA"]);
  const [series, load] = useState<Sample[][]>([]);
  const [error, warn] = useState(false);
  useEffect(() => {
    let active = true;
    load([]);
    warn(false);
    Promise.all(
      codes.map((code) =>
        api<{ history: Sample[] }>("reports/" + code + "/history"),
      ),
    )
      .then((values) => {
        if (active) load(values.map((v) => v.history));
      })
      .catch(() => {
        if (active) warn(true);
      });
    return () => {
      active = false;
    };
  }, [codes]);
  const years = [...new Set(series.flat().map((r) => Number(r.year)))]
    .sort((a, b) => a - b)
    .slice(-12);
  const values = series.map((rows) =>
    years.map((y) => rows.find((r) => Number(r.year) === y)?.value),
  );
  const all = values.flat().filter((v): v is number => typeof v === "number");
  const min = Math.floor(Math.min(...all)) - 1,
    max = Math.ceil(Math.max(...all)) + 1;
  const colors = ["var(--accent)", "var(--amber)"];
  return (
    <>
      <p>Life expectancy at birth · World Bank · years</p>
      <div className="dialog-row">
        {codes.map((code, i) => (
          <select
            key={i}
            title={countries.find((c) => c.code === code)?.name}
            style={{ color: colors[i] }}
            aria-label={"Country " + (i + 1)}
            value={code}
            onChange={(e) =>
              choose(codes.map((c, j) => (i === j ? e.target.value : c)))
            }
          >
            {countries.map((c) => (
              <option
                disabled={codes[1 - i] === c.code}
                key={c.code}
                value={c.code}
              >
                {c.name}
              </option>
            ))}
          </select>
        ))}
      </div>
      {error ? (
        <p role="alert">History unavailable</p>
      ) : !series.length ? (
        <p>Loading history…</p>
      ) : !all.length ? (
        <p>No estimates available</p>
      ) : (
        <>
          <svg
            viewBox="0 0 540 225"
            role="img"
            aria-label="Life expectancy comparison"
          >
            {[0, 1, 2].map((n) => (
              <g key={n}>
                <text x="0" y={20 + 80 * n} fill="currentColor">
                  {(max - ((max - min) * n) / 2).toFixed(1)}
                </text>
                <path d={`M42 ${15 + 80 * n}H525`} stroke="var(--line)" />
              </g>
            ))}
            {years.map((year, j) => {
              const x = (k: number) =>
                years.length === 1
                  ? 280
                  : 54 +
                    (455 * (years[k] - years[0])) / (years.at(-1)! - years[0]);
              const y = (v: number) => 15 + (160 * (max - v)) / (max - min);
              return (
                <g key={year}>
                  <text
                    x={x(j)}
                    y={207}
                    fontSize={12}
                    textAnchor="middle"
                    fill="currentColor"
                  >
                    {year}
                  </text>
                  {values.map((row, i) => {
                    const v = row[j],
                      prev = row[j - 1];
                    return v == null ? null : (
                      <g key={i}>
                        {prev != null && year === years[j - 1] + 1 && (
                          <line
                            x1={x(j - 1)}
                            x2={x(j)}
                            y1={y(prev)}
                            y2={y(v)}
                            stroke={colors[i]}
                            strokeWidth={2}
                          />
                        )}
                        <circle cx={x(j)} cy={y(v)} fill={colors[i]} r={4}>
                          <title>
                            {codes[i]} · {year} · {v}
                          </title>
                        </circle>
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </svg>
          <table>
            <thead>
              <tr>
                <th>Year</th>
                <th>{codes[0]}</th>
                <th>{codes[1]}</th>
              </tr>
            </thead>
            <tbody>
              {years
                .map((year, j) => (
                  <tr key={year}>
                    <td>{year}</td>
                    {values.map((row, i) => (
                      <td key={i}>{row[j] ?? "—"}</td>
                    ))}
                  </tr>
                ))
                .reverse()}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="atlas-dialog"
      onClose={close}
      aria-label={title}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="dialog-row">
        <h2>{title}</h2>
        <button aria-label="Close dialog" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Alerts({
  rules,
  save,
  layers,
  names,
  tab,
  countries,
}: {
  rules: Watch[];
  save: (r: Watch[]) => void;
  layers: Notice[][];
  names: string[];
  tab: number;
  countries: Country[];
}) {
  const [layer, pick] = useState(tab);
  const [country, select] = useState("");
  const options = new Set(layers[layer].map((r) => r.country));
  if (layer !== 3) countries.forEach((c) => options.add(c.name));
  return (
    <>
      <p>
        New records are checked every minute while this map is open. Rules are
        saved for this account on this browser.
      </p>
      <div className="dialog-row">
        <select
          aria-label="Alert type"
          value={layer}
          onChange={(e) => {
            pick(+e.target.value);
            select("");
          }}
        >
          {names.map((n, i) => (
            <option value={i} key={n}>
              {n}
            </option>
          ))}
        </select>
        <select
          aria-label="Alert location"
          title={country || "All locations"}
          value={country}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">All locations</option>
          {[...options].sort().map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <button
          disabled={
            !layers[layer].length ||
            rules.some((r) => r.country === country && r.layer === layer)
          }
          onClick={() => {
            const rule = { layer, country, seen: [] };
            save([
              ...rules,
              { ...rule, seen: watched(rule, layers[layer]).map(eventId) },
            ]);
          }}
        >
          Watch
        </button>
      </div>
      {rules.map((r, i) => {
        const fresh = unseen(r, layers[r.layer]);
        return (
          <section key={i}>
            <div className="dialog-row">
              <strong>
                {names[r.layer]} · {r.country || "All"} · {fresh.length} new
              </strong>
              {!!fresh.length && (
                <button
                  onClick={() =>
                    save(
                      rules.map((item) =>
                        item === r
                          ? {
                              ...r,
                              seen: watched(r, layers[r.layer]).map(eventId),
                            }
                          : item,
                      ),
                    )
                  }
                >
                  Mark read
                </button>
              )}
              <button onClick={() => save(rules.filter((v) => v !== r))}>
                Remove
              </button>
            </div>
            {fresh.map((v, j) => (
              <a key={j} href={v.url} target="_blank" rel="noreferrer">
                {v.title}
              </a>
            ))}
          </section>
        );
      })}
    </>
  );
}
export function Report({ rows, label }: { rows: Notice[]; label: string }) {
  function download() {
    const url = URL.createObjectURL(
      new Blob(["\uFEFF", csv(rows)], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "globalpulse.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  return (
    <>
      <p>
        GlobalPulse · {label} · {rows.length} records
      </p>
      <div className="dialog-row">
        <button disabled={!rows.length} onClick={download}>
          Download CSV
        </button>
        <button disabled={!rows.length} onClick={() => window.print()}>
          Print / Save PDF
        </button>
      </div>
      <div className="print-list">
        {rows.map((r, i) => (
          <article key={i}>
            <strong>{r.title}</strong>
            <p>
              {fields
                .filter((k) => k !== "title" && k !== "url")
                .map((k) => r[k])
                .filter(Boolean)
                .join(" · ")}
            </p>
            <a href={r.url}>{r.url}</a>
          </article>
        ))}
      </div>
    </>
  );
}
