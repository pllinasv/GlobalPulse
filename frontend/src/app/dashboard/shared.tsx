import { useState, useEffect } from "react";
import { api } from "../Session";
export function useData<T>(path: string, version = 0, interval = 0) {
  const [data, set] = useState<T>();
  const [error, warn] = useState("");
  useEffect(() => {
    let alive = true;
    set(undefined);
    warn("");
    if (!path) return;
    function load() {
      api<T>(path)
        .then((value) => {
          if (alive) {
            set(value);
            warn("");
          }
        })
        .catch((e) => {
          if (alive) warn(e.message);
        });
    }
    load();
    const timer = interval ? setInterval(load, interval) : undefined;
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [path, version, interval]);
  return { data, error };
}
export type Row = Record<string, string | number | null | boolean>;
export type Page = { items: Row[]; total: number; incomplete: string[] };
export type Health = {
  database: string;
  ingestion: string;
  sources: Record<
    string,
    {
      status: string;
      age_seconds: number | null;
      last_success: string | null;
      last_error: string | null;
    }
  >;
};
export function Table({ rows }: { rows: Row[] }) {
  if (!rows.length) return <p>No records yet.</p>;
  const keys = Object.keys(rows[0]);
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {keys.map((k) => (
              <th key={k}>{k.replaceAll("_", " ")}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {keys.map((k) => (
                <td key={k}>
                  {typeof r[k] === "number"
                    ? Number((r[k] as number).toFixed(2))
                    : String(r[k] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({
  page,
  total,
  go,
}: {
  page: number;
  total: number;
  go: (page: number) => void;
}) {
  return (
    <div className="bar">
      <button disabled={page <= 1} onClick={() => go(page - 1)}>
        Previous
      </button>
      {page} / {Math.max(1, Math.ceil(total / 10))}
      <button disabled={page * 10 >= total} onClick={() => go(page + 1)}>
        Next
      </button>
    </div>
  );
}
