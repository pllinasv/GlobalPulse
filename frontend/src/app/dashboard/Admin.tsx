import { useEffect, useState } from "react";
import { api, type Person } from "../Session";
import {
  Pager,
  Table,
  useData,
  type Page,
  type Row,
  type Health,
} from "./shared";

function Users({ version }: { version: number }) {
  const [page, go] = useState(1);
  const [role, filter] = useState("");
  const [edit, select] = useState<Person>();
  const [refresh, reload] = useState(0);
  const [error, warn] = useState("");
  const { data, error: loadError } = useData<{
    items: Person[];
    total: number;
  }>(
    "users?limit=10&page=" + page + (role ? "&role=" + role : ""),
    version + refresh,
  );
  async function save(fn: () => Promise<unknown>) {
    try {
      warn("");
      await fn();
      reload((n) => n + 1);
      select(undefined);
    } catch (e) {
      warn((e as Error).message);
    }
  }
  return (
    <>
      <section className="panel">
        <div className="bar">
          <h2>Accounts</h2>
          <select
            aria-label="Filter by role"
            value={role}
            onChange={(e) => {
              filter(e.target.value);
              go(1);
            }}
          >
            <option value="">All roles</option>
            <option>user</option>
            <option>admin</option>
          </select>
        </div>
        {loadError}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{p.email}</td>
                  <td>{p.role}</td>
                  <td>
                    <button onClick={() => select(p)}>Edit</button>{" "}
                    <button
                      onClick={() => {
                        if (confirm("Deactivate " + p.email + "?"))
                          save(() => api("users/" + p.id, "DELETE"));
                      }}
                    >
                      Deactivate
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} total={data?.total ?? 0} go={go} />
      </section>
      <form
        key={edit?.id ?? refresh}
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          const form = Object.fromEntries(new FormData(e.currentTarget));
          save(async () => {
            if (edit) {
              await api("users/" + edit.id, "PUT", {
                name: form.name,
                email: form.email,
              });
              if (form.role !== edit.role)
                await api("users/" + edit.id + "/role", "PUT", {
                  role: form.role,
                });
            } else await api("auth/register", "POST", form);
          });
        }}
      >
        <h2>{edit ? "Edit account" : "New account"}</h2>
        <div className="bar">
          <label>
            Name
            <input name="name" required defaultValue={edit?.name} />
          </label>
          <label>
            Email
            <input
              type="email"
              name="email"
              required
              defaultValue={edit?.email}
            />
          </label>
          <label>
            Role
            <select name="role" defaultValue={edit?.role}>
              <option>user</option>
              <option>admin</option>
            </select>
          </label>
          {!edit && (
            <label>
              Password
              <input type="password" name="password" required minLength={10} />
            </label>
          )}
          <button className="action">Save</button>
          {edit && (
            <button type="button" onClick={() => select(undefined)}>
              Cancel
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
      </form>
    </>
  );
}
type Run = {
  run_id: string;
  status: string;
  finished: boolean;
  fetched: number;
  stored: number;
  error: string;
};
function Ingestion({ version }: { version: number }) {
  const [source, select] = useState("countries");
  const [run, set] = useState<Run>();
  const [error, warn] = useState("");
  const [page, go] = useState(1),
    [rawPage, rawGo] = useState(1);
  const [busy, wait] = useState(false);
  const state = useData<Health>("health", version, 15000);
  const history = useData<Page>(
    "etl/" + source + "/history?limit=10&page=" + page,
    version,
    5000,
  );
  const raw = useData<Page>(
    "admin/raw/" + source + "?limit=10&page=" + rawPage,
    version + (run?.finished ? 1 : 0),
  );
  const [revision, reload] = useState(0);
  const last = useData<Page>(
    "etl/" + source + "/history?limit=10&page=1",
    version + revision,
  );
  const id = run?.run_id;
  useEffect(() => {
    if (!id) return;
    const stream = new EventSource("/api/runs/" + id + "/watch");
    stream.onmessage = (e) => {
      const progress = JSON.parse(e.data);
      set(progress);
      if (progress.finished) {
        stream.close();
        wait(false);
        reload((n) => n + 1);
      }
    };
    stream.onerror = () => {
      stream.close();
      wait(false);
      warn("Progress stream interrupted. Check the history below.");
    };
    return () => stream.close();
  }, [id]);
  async function start() {
    wait(true);
    warn("");
    set(undefined);
    try {
      set(
        await api<Run>("etl/" + source + "/run", "POST", undefined, {
          "Idempotency-Key": crypto.randomUUID(),
        }),
      );
    } catch (e) {
      warn((e as Error).message);
      wait(false);
    }
  }
  return (
    <>
      <section className="panel">
        <div className="bar">
          <h2>Data ingestion</h2>
          <select
            aria-label="Source"
            disabled={busy}
            value={source}
            onChange={(e) => {
              select(e.target.value);
              go(1);
              rawGo(1);
              set(undefined);
              warn("");
            }}
          >
            {Object.keys(state.data?.sources ?? {}).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <button disabled={busy} className="action" onClick={start}>
            {busy ? "Running…" : "Run now"}
          </button>
        </div>
        <p role="status">
          {run &&
            [
              run.status,
              run.fetched + " fetched",
              run.stored + " stored",
              run.error,
            ]
              .filter(Boolean)
              .join(" · ")}{" "}
          {error || history.error || state.error}
        </p>
        <Table
          rows={(history.data?.items ?? last.data?.items ?? []).map((r) => ({
            started: r.started,
            status: r.status,
            fetched: r.fetched,
            stored: r.stored,
            error: r.error,
            ended: r.ended,
          }))}
        />
        <Pager page={page} total={history.data?.total ?? 0} go={go} />
      </section>
      <details className="panel">
        <summary>
          Original source fields · {raw.data?.total ?? 0} records
        </summary>
        {raw.error}
        <pre>{JSON.stringify(raw.data?.items, null, 2)}</pre>
        <Pager page={rawPage} total={raw.data?.total ?? 0} go={rawGo} />
      </details>
    </>
  );
}

type Cut = {
  cut: number;
  ratio: number;
  groups: string[][];
  shots: number;
  execution_seconds: number;
  queue_seconds: number;
};
type Job = {
  id: string;
  status: string;
  provider?: string;
  simulator?: Cut;
  hardware?: Cut;
  optimum?: Cut;
  years: number[];
  fallback?: string;
  error?: string;
};
function Quantum({ version }: { version: number }) {
  const [id, pick] = useState(""),
    [error, warn] = useState("");
  const recent = useData<{
    items: { _id: string; status: string; items: string[] }[];
  }>("quantum/jobs", version, 4000);
  const job = useData<Job>(id ? "quantum/jobs/" + id : "", version, 2500);
  const data = job.data;
  return (
    <>
      <form
        className="panel"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          try {
            warn("");
            const result = await api<Job>("quantum/jobs", "POST", {
              items: String(form.get("items"))
                .trim()
                .toUpperCase()
                .split(/[,\s]+/),
              start: Number(form.get("from")),
              end: Number(form.get("to")),
            });
            pick(result.id);
          } catch (e) {
            warn((e as Error).message);
          }
        }}
      >
        <h2>Country comparison · Max-Cut</h2>
        <p>
          Split 4–10 countries into two groups using differences in average life
          expectancy over shared years. QAOA runs locally by default.
        </p>
        <div className="bar">
          <label>
            Country codes
            <input
              name="items"
              defaultValue="ESP FRA IND BRA JPN USA"
              required
            />
          </label>
          <label>
            From
            <input type="number" name="from" defaultValue="2015" required />
          </label>
          <label>
            Through
            <input type="number" name="to" defaultValue="2024" required />
          </label>
          <button className="action">Submit job</button>
        </div>
        {(error || job.error || recent.error) && (
          <p role="alert">{error || job.error || recent.error}</p>
        )}
      </form>
      {data && (
        <section className="panel">
          <h2>
            {data.status} · {data.provider ?? "QAOA"}
          </h2>
          <p>{data.fallback || data.error}</p>
          {data.optimum && (
            <>
              <p>Shared years · {data.years.join(", ")}</p>
              <Table
                rows={(["simulator", "hardware", "optimum"] as const).flatMap(
                  (name) => {
                    const r = data[name];
                    return r
                      ? [
                          {
                            method: name,
                            cut: r.cut,
                            ratio: r.ratio,
                            shots: r.shots,
                            queue_s: r.queue_seconds,
                            execution_s: r.execution_seconds,
                            group_a: r.groups[0].join(", "),
                            group_b: r.groups[1].join(", "),
                          },
                        ]
                      : [];
                  },
                )}
              />
            </>
          )}
        </section>
      )}
      <section className="panel">
        <h2>Recent jobs</h2>
        {recent.data?.items.map((j) => (
          <button key={j._id} onClick={() => pick(j._id)}>
            {j.status} · {j.items.join(" ")} · {j._id.slice(0, 6)}
          </button>
        ))}
      </section>
    </>
  );
}
export default function Admin({
  tab,
  version,
}: {
  tab: string;
  version: number;
}) {
  const usage = useData<{ endpoints: Row[]; users: Row[] }>(
    tab === "Usage" ? "admin/usage" : "",
    version,
  );
  if (tab === "Users") return <Users version={version} />;
  if (tab === "Ingestion") return <Ingestion version={version} />;
  if (tab === "Quantum") return <Quantum version={version} />;
  return (
    <>
      {usage.error}
      {(["endpoints", "users"] as const).map((field) => (
        <section className="panel" key={field}>
          <h2>Requests by {field}</h2>
          <Table
            rows={(usage.data?.[field] ?? []).map((r) => ({
              ...r,
              error_percent: (100 * Number(r.errors)) / Number(r.requests),
            }))}
          />
        </section>
      ))}
    </>
  );
}
