"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, LogOut, RefreshCw } from "lucide-react";
import { api, useAccount, type Person } from "../Session";
import BrandMark from "../BrandMark";
import Admin from "./Admin";

import {
  useData,
  Table,
  Pager,
  type Row,
  type Page,
  type Health,
} from "./shared";
function Chart({ rows }: { rows: Row[] }) {
  const max = Math.max(
    1,
    ...rows.flatMap((r) => [Number(r.cdc), Number(r.who)]),
  );
  const first = Number(rows[0].year);
  const span = Number(rows[rows.length - 1].year) - first;
  const x = (i: number) =>
    span ? `${6 + (88 * (Number(rows[i].year) - first)) / span}%` : "50%";
  const y = (n: number) => 145 - (n / max) * 112;
  return (
    <section className="panel">
      <h2>Published notices by year</h2>
      <p>
        <span style={{ color: "var(--accent)" }}>● WHO</span>　
        <span style={{ color: "var(--amber)" }}>● CDC including travel</span>
      </p>
      <svg
        className="annual"
        role="img"
        aria-label="Annual WHO and CDC publication counts"
      >
        {[0, 1, 2].map((n) => (
          <line
            key={n}
            x1="3%"
            x2="97%"
            y1={145 - n * 56}
            y2={145 - n * 56}
            stroke="var(--line)"
            strokeDasharray="3 5"
          />
        ))}
        {rows.map((r, i) => (
          <text key={i} x={x(i)} y="186">
            {r.year}
          </text>
        ))}
        {["who", "cdc"].map((source, j) => (
          <g key={source} fill={j ? "var(--amber)" : "var(--accent)"}>
            {rows.map((r, i) =>
              r[source] === null ? null : (
                <g key={i}>
                  {i > 0 &&
                    rows[i - 1][source] !== null &&
                    Number(r.year) === Number(rows[i - 1].year) + 1 && (
                      <line
                        x1={x(i - 1)}
                        x2={x(i)}
                        y1={y(Number(rows[i - 1][source]))}
                        y2={y(Number(r[source]))}
                        stroke={j ? "var(--amber)" : "var(--accent)"}
                        strokeWidth="2"
                      />
                    )}
                  <circle cx={x(i)} cy={y(Number(r[source]))} r="4" />
                  <text x={x(i)} y={y(Number(r[source])) + (j ? 19 : -16)}>
                    {r[source]}
                  </text>
                </g>
              ),
            )}
          </g>
        ))}
      </svg>
      <p>
        Counts cover the latest provider feeds. Gaps indicate missing years. A
        publication may cover several countries.
      </p>
      <details>
        <summary>Annual values</summary>
        <Table rows={rows} />
      </details>
    </section>
  );
}

function Analytics({ version }: { version: number }) {
  const [country, select] = useState("");
  const [start, from] = useState(""),
    [end, to] = useState("");
  const [metric, choose] = useState("country-profile");
  const [page, go] = useState(1);
  const query =
    "?" +
    new URLSearchParams({
      ...(country && { country }),
      ...(start && { start }),
      ...(end && { end }),
    });
  const countries = useData<{ countries: { code: string; name: string }[] }>(
    "reports",
    version,
  );
  const summary = useData<Record<string, number>>(
    "analytics/global-summary" + query,
    version,
  );
  const table = useData<Page>(
    "analytics/" + metric + query + "&page=" + page + "&limit=10",
    version,
  );
  const trend = useData<Page>(
    "analytics/trends" + query + "&limit=100",
    version,
  );
  const mine = useData<Page>("analytics/my-usage", version);
  return (
    <>
      <div className="bar filters">
        <label>
          Country
          <select
            value={country}
            onChange={(e) => {
              select(e.target.value);
              go(1);
            }}
          >
            <option value="">All countries</option>
            {countries.data?.countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            value={start}
            onChange={(e) => {
              from(e.target.value);
              go(1);
            }}
          />
        </label>
        <label>
          Through
          <input
            type="date"
            value={end}
            onChange={(e) => {
              to(e.target.value);
              go(1);
            }}
          />
        </label>
      </div>
      {(table.error || trend.error || summary.error) && (
        <p role="alert">{table.error || trend.error || summary.error}</p>
      )}
      {!!trend.data?.incomplete.length && (
        <p role="status">
          Incomplete sources · {trend.data.incomplete.join(", ")}
        </p>
      )}
      <div className="totals">
        {[
          ["notices", "Notices"],
          ["locations", "Countries with notices"],
          ["indicator_countries", "Countries with estimates"],
        ].map(([key, title]) => (
          <div key={key}>
            {title}
            <strong>{summary.data?.[key] ?? "—"}</strong>
          </div>
        ))}
      </div>
      {trend.data?.items.length ? (
        <Chart rows={trend.data.items} />
      ) : (
        <p>No dated notices in this selection.</p>
      )}
      <section className="panel">
        <select
          aria-label="Report"
          value={metric}
          onChange={(e) => {
            choose(e.target.value);
            go(1);
          }}
        >
          <option value="country-profile">Country profiles</option>
          <option value="regional-comparison">Regional comparison</option>
          <option value="source-comparison">WHO and CDC overlap</option>
        </select>
        <Table rows={table.data?.items ?? []} />
        <Pager page={page} total={table.data?.total ?? 0} go={go} />
      </section>
      <details className="panel">
        <summary>My API usage · past 30 days</summary>
        <Table rows={mine.data?.items ?? []} />
      </details>
    </>
  );
}
function Profile() {
  const user = useAccount();
  const [error, warn] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api<Person>("users/" + user.id, "PUT", {
        name: f.get("name"),
        email: f.get("email"),
        ...(f.get("password") ? { password: f.get("password") } : {}),
      });
      location.reload();
    } catch (e) {
      warn((e as Error).message);
    }
  }
  return (
    <form className="panel" onSubmit={submit}>
      <h2>My profile · {user.role}</h2>
      <label>
        Name
        <input name="name" defaultValue={user.name} required />
      </label>
      <label>
        Email
        <input type="email" name="email" defaultValue={user.email} required />
      </label>
      <label>
        New password (optional)
        <input name="password" type="password" minLength={10} />
      </label>
      <div className="bar">
        <button className="action">Save profile</button>
        <button
          type="button"
          onClick={async () => {
            if (confirm("Deactivate your account?"))
              try {
                await api("users/" + user.id, "DELETE");
                location.reload();
              } catch (e) {
                warn((e as Error).message);
              }
          }}
        >
          Deactivate account
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export default function Dashboard() {
  const user = useAccount();
  const [tab, set] = useState("Analytics");
  const [version, update] = useState(0);
  const health = useData<Health>("health", version, 30000);
  return (
    <main className="portal dashboard">
      <header>
        <Link href="/">
          <ArrowLeft size={16} /> Live map
        </Link>
        <h1>
          <BrandMark /> Dashboard
        </h1>
        <strong>{user.name}</strong>
        <button
          onClick={async () => {
            try {
              await api("auth/logout", "POST");
            } finally {
              location.href = "/";
            }
          }}
        >
          <LogOut size={15} /> Sign out
        </button>
      </header>
      <nav>
        {[
          "Analytics",
          "Profile",
          "Sources",
          ...(user.role === "admin"
            ? ["Users", "Ingestion", "Usage", "Quantum"]
            : []),
        ].map((label) => (
          <button
            key={label}
            aria-pressed={tab === label}
            onClick={() => set(label)}
          >
            {label}
          </button>
        ))}
        <button aria-label="Refresh" onClick={() => update(version + 1)}>
          <RefreshCw size={16} />
        </button>
      </nav>
      {tab === "Analytics" ? (
        <Analytics version={version} />
      ) : tab === "Profile" ? (
        <Profile />
      ) : tab === "Sources" ? (
        <section className="panel">
          <h2>Data sources</h2>
          <p>
            Database · {health.data?.database}　Ingestion ·{" "}
            {health.data?.ingestion}
          </p>
          <Table
            rows={Object.entries(health.data?.sources ?? {}).map(
              ([source, d]) => ({
                source,
                status: d.status,
                last_success: d.last_success
                  ? new Date(d.last_success).toLocaleString()
                  : "—",
                age_seconds: d.age_seconds,
                last_error: d.last_error,
              }),
            )}
          />
          {health.error}
        </section>
      ) : (
        user.role === "admin" && <Admin key={tab} tab={tab} version={version} />
      )}
    </main>
  );
}
