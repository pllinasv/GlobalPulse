"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import "./dashboard.css";

type Tokens = { access_token: string; refresh_token: string; role: string };
type Summary = { total_records: number; by_source: Record<string, number>; by_country: Record<string, number>; incomplete_sources: string[] };
type Day = { date: string; counts: Record<string, number> };
type Timeline = { items: Day[]; total: number };
type Account = { id: number; username: string; role: string };
const sources = ["world_bank", "who", "cdc", "cdc_travel", "gdelt", "gdacs", "usgs"];
const colors = ["#a45b3c", "#58734b", "#b18b36", "#53717b", "#7d6a86", "#986f58", "#71816c"];

export default function Dashboard() {
  const [tokens, setTokens] = useState<Tokens | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [users, setUsers] = useState<Account[]>([]);
  const [usage, setUsage] = useState<{ by_endpoint: { path: string; requests: number; errors: number }[] } | null>(null);
  const [raw, setRaw] = useState<{ source: string; country?: string; payload: { title?: string } }[]>([]);
  const [sourceHealth, setSourceHealth] = useState<Record<string, { status: string; ended_at?: string } | null>>({});
  const [runHistory, setRunHistory] = useState<{ id: string; status: string; fetched: number; stored: number }[]>([]);
  const [runs, setRuns] = useState<Record<string, string>>({});
  const [runStatus, setRunStatus] = useState("");
  const [source, setSource] = useState("who");
  const [quantumItems, setQuantumItems] = useState("");
  const [periodStart, setPeriodStart] = useState("2026-01-01");
  const [periodEnd, setPeriodEnd] = useState("2026-12-31");
  const [quantumJob, setQuantumJob] = useState("");
  const [quantumResult, setQuantumResult] = useState<{ status: string; result?: { approximation_ratio: number; where: string; cut_value: number; exact_optimum: number } } | null>(null);
  useEffect(() => {
    const saved = sessionStorage.getItem("globalpulse-session");
    if (saved) setTokens(JSON.parse(saved));
  }, []);
  const request = useCallback(async (path: string, method = "GET", body?: object) => {
    const response = await fetch(`/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens?.access_token ?? ""}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error?.message ?? `Request failed (${response.status})`);
    }
    return response.status === 204 ? null : response.json();
  }, [tokens]);
  useEffect(() => {
    if (!tokens) return;
    Promise.all([request("/analytics/summary"), request("/analytics/timeline?limit=100")])
      .then(([a, b]) => { setSummary(a); setTimeline(b); })
      .catch((error) => setMessage(error.message));
    if (tokens.role === "admin") {
      request("/users").then((result) => setUsers(result.items)).catch((error) => setMessage(error.message));
      request("/admin/usage").then(setUsage).catch((error) => setMessage(error.message));
      request("/admin/records?limit=10").then((result) => setRaw(result.items)).catch((error) => setMessage(error.message));
      request("/admin/sources").then((result) => setSourceHealth(result.sources)).catch((error) => setMessage(error.message));
    }
  }, [tokens, request]);
  useEffect(() => {
    if (tokens?.role !== "admin") return;
    request(`/etl/${source}/history?limit=5`).then((result) => setRunHistory(result.items)).catch((error) => setMessage(error.message));
  }, [tokens, source, request]);
  useEffect(() => {
    const runId = runs[source];
    if (!runId) return;
    const timer = window.setInterval(() => request(`/etl/runs/${runId}`).then((run) => {
      setRunStatus(`${run.status}: ${run.fetched} fetched, ${run.stored} stored`);
      if (run.status === "done" || run.status === "failed") {
        window.clearInterval(timer);
        request(`/etl/${source}/history?limit=5`).then((result) => setRunHistory(result.items)).catch(() => undefined);
        request("/admin/sources").then((result) => setSourceHealth(result.sources)).catch(() => undefined);
      }
    }).catch((error) => { setMessage(error.message); window.clearInterval(timer); }), 1500);
    return () => window.clearInterval(timer);
  }, [runs, source, request]);
  useEffect(() => {
    if (!quantumJob) return;
    const timer = window.setInterval(() => request(`/quantum/jobs/${quantumJob}`).then((job) => {
      setQuantumResult(job);
      if (job.status === "done" || job.status === "failed") window.clearInterval(timer);
    }).catch((error) => { setMessage(error.message); window.clearInterval(timer); }), 2000);
    return () => window.clearInterval(timer);
  }, [quantumJob, request]);
  async function authenticate(action: "login" | "register") {
    setMessage("");
    try {
      const response = await fetch(`/api/auth/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message ?? "Authentication failed");
      if (action === "register") return setMessage("Account created. Sign in to view your dashboard.");
      sessionStorage.setItem("globalpulse-session", JSON.stringify(data));
      setTokens(data);
      setPassword("");
    } catch (error) { setMessage((error as Error).message); }
  }
  async function signOut() {
    if (tokens) await request("/auth/logout", "POST", { refresh_token: tokens.refresh_token }).catch(() => undefined);
    sessionStorage.removeItem("globalpulse-session");
    setTokens(null);
    setSummary(null);
    setTimeline(null);
  }
  async function runSource() {
    try {
      const result = await request(`/etl/${source}/run`, "POST");
      setRuns((current) => ({ ...current, [source]: result.run_id }));
      setRunStatus("queued");
      setMessage(`Started ${source} ingestion: ${result.run_id}`);
    } catch (error) { setMessage((error as Error).message); }
  }
  async function reloadUsers() {
    const result = await request("/users");
    setUsers(result.items);
  }
  async function createUser() {
    try {
      const response = await fetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message ?? "Could not create user");
      setUsername(""); setPassword("");
      await reloadUsers();
    } catch (error) { setMessage((error as Error).message); }
  }
  async function changeUserRole(user: Account, role: string) {
    try { await request(`/users/${user.id}/role`, "PUT", { role }); await reloadUsers(); }
    catch (error) { setMessage((error as Error).message); }
  }
  async function deleteUser(user: Account) {
    try { await request(`/users/${user.id}`, "DELETE"); await reloadUsers(); }
    catch (error) { setMessage((error as Error).message); }
  }
  async function submitQuantum() {
    try {
      const result = await request("/quantum/jobs", "POST", { items: quantumItems.split(",").map((item) => item.trim()).filter(Boolean), start: periodStart, end: periodEnd });
      setQuantumJob(result.job_id);
      setQuantumResult({ status: "queued" });
    } catch (error) { setMessage((error as Error).message); }
  }
  const chart = useMemo(() => {
    const days = timeline?.items ?? [];
    const maximum = Math.max(1, ...days.flatMap((day) => sources.map((item) => day.counts[item] ?? 0)));
    return sources.map((item, index) => ({ source: item, color: colors[index], points: days.map((day, i) => `${days.length === 1 ? 400 : i * 780 / (days.length - 1)},${190 - (day.counts[item] ?? 0) * 170 / maximum}`).join(" ") }));
  }, [timeline]);
  return <main className="dashboard">
    <header><Link href="/">GlobalPulse</Link><span>Analytics dashboard</span>{tokens && <button onClick={signOut}>Sign out</button>}</header>
    {!tokens ? <section className="auth-card"><h1>Sign in</h1><p>Explore stored source reports and analytics.</p>
      <label>Username<input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" /></label>
      <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" /></label>
      <div><button onClick={() => authenticate("login")}>Sign in</button><button onClick={() => authenticate("register")}>Create account</button></div>
    </section> : <div className="dashboard-grid">
      <section><h1>Stored source data</h1><p>{summary?.total_records ?? "—"} records across {Object.keys(summary?.by_source ?? {}).length} sources</p>
        {summary?.incomplete_sources.length ? <small>Sources without stored data: {summary.incomplete_sources.join(", ")}</small> : null}
        <div className="source-cards">{sources.map((item) => <div key={item}><strong>{summary?.by_source[item] ?? 0}</strong><span>{item.replaceAll("_", " ")}</span></div>)}</div>
      </section>
      <section><h2>Records by publication date</h2><p>Overlay of stored records by source. Counts are reports, not verified disease cases.</p>
        <svg viewBox="0 0 800 210" role="img" aria-label="Daily stored record counts by source"><path d="M0 190H800" stroke="#b7b7a8" />{chart.map((line) => <polyline key={line.source} points={line.points} fill="none" stroke={line.color} strokeWidth="2.5" />)}</svg>
        <div className="chart-key">{chart.map((line) => <span key={line.source}><i style={{ background: line.color }} />{line.source.replaceAll("_", " ")}</span>)}</div>
      </section>
      <section><h2>Top reported countries</h2><ul>{Object.entries(summary?.by_country ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, count]) => <li key={name}>{name}<strong>{count}</strong></li>)}</ul></section>
      {tokens.role === "admin" && <section><h2>Administration</h2><p>Trigger ingestion and review registered users.</p>
        <div className="admin-actions"><select aria-label="Ingestion source" value={source} onChange={(event) => setSource(event.target.value)}>{sources.map((item) => <option key={item}>{item}</option>)}</select><button onClick={runSource}>Run ETL</button></div>
        {runs[source] && <p>Run {runs[source]} · {runStatus}</p>}
        <h3>Recent runs for {source}</h3><ul>{runHistory.map((run) => <li key={run.id}>{run.status}<strong>{run.fetched} fetched · {run.stored} stored</strong></li>)}</ul>
        <h3>Source health</h3><ul>{sources.map((item) => <li key={item}>{item.replaceAll("_", " ")}<strong>{sourceHealth[item]?.status ?? "No run yet"}</strong></li>)}</ul>
        <h3>Users</h3><div className="admin-actions"><input aria-label="New username" placeholder="Username" value={username} onChange={(event) => setUsername(event.target.value)} /><input aria-label="New password" placeholder="Password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} /><button onClick={createUser}>Add user</button></div>
        <ul>{users.map((user) => <li key={user.id}>{user.username}<span><select aria-label={`Role for ${user.username}`} value={user.role} onChange={(event) => changeUserRole(user, event.target.value)}><option value="user">User</option><option value="admin">Admin</option></select><button onClick={() => deleteUser(user)}>Delete</button></span></li>)}</ul>
        <h3>Recent raw records</h3><ul>{raw.map((item, index) => <li key={index}>{item.source} · {item.country || "Global"}<strong>{item.payload.title || "Record"}</strong></li>)}</ul>
        <h3>API usage</h3><ul>{usage?.by_endpoint.slice(0, 10).map((item) => <li key={item.path}>{item.path}<strong>{item.requests} requests · {item.errors} errors</strong></li>)}</ul>
        <h3>Quantum Max-Cut job</h3><p>Choose 4–10 countries with stored records. The simulator is used by default.</p>
        <div className="quantum-form"><input aria-label="Countries for quantum job" placeholder="Spain, France, Germany, Italy" value={quantumItems} onChange={(event) => setQuantumItems(event.target.value)} /><input aria-label="Start date" type="date" value={periodStart} onChange={(event) => setPeriodStart(event.target.value)} /><input aria-label="End date" type="date" value={periodEnd} onChange={(event) => setPeriodEnd(event.target.value)} /><button onClick={submitQuantum}>Submit job</button></div>
        {quantumResult && <p>Job {quantumResult.status}{quantumResult.result ? ` · ${quantumResult.result.where} · cut ${quantumResult.result.cut_value.toFixed(2)} / ${quantumResult.result.exact_optimum.toFixed(2)} · ratio ${quantumResult.result.approximation_ratio.toFixed(2)}` : ""}</p>}
      </section>}
    </div>}
    {message && <p className="dashboard-message" role="status">{message}</p>}
  </main>;
}
