import { useEffect, useState } from "react";

type Sample = { year: string; value: number };
type Props = {
  code?: string;
  years: number[];
  cutoff: number;
  estimate?: number;
};
export default function CountryHistory({ code, years, cutoff }: Props) {
  const [history, setHistory] = useState<Sample[] | null>(null);
  const [failed, fail] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [retry, refresh] = useState(0);
  useEffect(() => {
    if (!code) return;
    const controller = new AbortController();
    fail(false);
    fetch("/api/reports/" + code + "/history", { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(({ history }) => setHistory(history))
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [code, retry]);
  const counts = new Map<number, number>();
  for (const y of years) counts.set(y, (counts.get(y) ?? 0) + 1);
  const annual = code
    ? (history?.filter((d) => Number(d.year) <= cutoff).slice(-10) ?? [])
    : Array.from(counts, ([y, value]) => ({ year: String(y), value })).sort(
        (a, b) => a.year.localeCompare(b.year),
      );
  const point = annual[selected ?? annual.length - 1] ?? annual.at(-1);
  const max = Math.max(1, ...annual.map((d) => d.value));
  const min = code
    ? Math.floor(Math.min(...annual.map((d) => d.value))) - 0.5
    : 0;
  const start = Number(annual[0]?.year);
  const span = Number(annual.at(-1)?.year) - start;
  const x = (d: Sample) =>
    span ? 14 + (272 * (Number(d.year) - start)) / span : 150;
  const y = (d: Sample) => 86 - ((d.value - min) / (max - min)) * 68;
  return (
    <section className="country-history">
      <div>
        <strong>
          {code ? "Life expectancy at birth" : "Published notices"}
        </strong>
        {point && (
          <output>
            {point.year} · {point.value}
            {code ? " yr" : ""}
          </output>
        )}
      </div>
      {failed ? (
        <p>
          History unavailable.{" "}
          <button onClick={() => refresh((n) => n + 1)}>Retry</button>
        </p>
      ) : code && !history ? (
        <p>Loading World Bank history…</p>
      ) : !point ? (
        <p>No dated records available.</p>
      ) : (
        <>
          <svg
            viewBox="0 0 300 105"
            role="img"
            aria-label={
              code
                ? "Annual life expectancy in years"
                : "Publication counts by year"
            }
          >
            {[18, 52, 86].map((n) => (
              <path
                key={n}
                d={"M0 " + n + "H300"}
                stroke="#38494b"
                strokeDasharray="3 4"
              />
            ))}
            {annual.map((d, i) => (
              <g
                key={d.year}
                onMouseEnter={() => setSelected(i)}
                onClick={() => setSelected(i)}
              >
                {code ? (
                  <>
                    {i > 0 &&
                      Number(d.year) === Number(annual[i - 1].year) + 1 && (
                        <line
                          x1={x(annual[i - 1])}
                          y1={y(annual[i - 1])}
                          x2={x(d)}
                          y2={y(d)}
                          stroke="var(--accent)"
                          strokeWidth={2}
                        />
                      )}
                    <circle
                      cx={x(d)}
                      cy={y(d)}
                      r={point === d ? 5 : 3}
                      fill={point === d ? "white" : "var(--accent)"}
                    />
                  </>
                ) : (
                  <rect
                    x={x(d) - 9}
                    y={y(d)}
                    width={18}
                    height={86 - y(d)}
                    fill={point === d ? "white" : "var(--accent)"}
                  />
                )}
                <text
                  x={x(d)}
                  y={code && y(d) > 60 ? y(d) + 13 : y(d) - 8}
                  textAnchor="middle"
                >
                  {d.value}
                </text>
                {(i === 0 || i === annual.length - 1) && (
                  <text x={x(d)} y={101} textAnchor="middle">
                    {d.year}
                  </text>
                )}
                <rect
                  x={x(d) - 13}
                  width={26}
                  height={100}
                  fill="transparent"
                />
              </g>
            ))}
          </svg>
          <p>
            {code
              ? "World Bank · Latest available years."
              : "Filtered WHO and CDC publications. Coverage varies by year. Counts refer to notices, not cases."}
          </p>
          <details>
            <summary>Annual values</summary>
            {annual.map((d) => (
              <div key={d.year}>
                {d.year}
                <b>
                  {d.value}
                  {code ? " years" : ""}
                </b>
              </div>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
