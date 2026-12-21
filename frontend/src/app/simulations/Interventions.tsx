import { useEffect, useState } from "react";
import { api, useAccount } from "../Session";
import {
  forecast,
  noMeasures,
  places,
  type Game,
  type Policy,
} from "./world-game";

type Job = {
  id: string;
  status: string;
  error?: string;
  simulator?: { groups: string[][]; ratio: number };
};
function QuantumGroups({
  apply,
  origin,
}: {
  apply: (group: string[]) => void;
  origin: string;
}) {
  const [job, set] = useState<Job>();
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const items = [
    origin,
    ...places.map((p) => p.id).filter((id) => id !== origin),
  ].slice(0, 8);
  const id = job?.id;
  const pending = !!id && !["failed", "done"].includes(job.status);
  useEffect(() => {
    if (!id || !pending) return;
    let active = true;
    let timer: number;
    async function poll() {
      try {
        const data = await api<Job>("quantum/jobs/" + id);
        if (!active) return;
        set(data);
        if (!["failed", "done"].includes(data.status))
          timer = window.setTimeout(poll, 2000);
      } catch (e) {
        if (active) {
          warn((e as Error).message);
          set(undefined);
        }
      }
    }
    timer = window.setTimeout(poll, 1200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, pending]);
  async function run() {
    wait(true);
    warn("");
    set(undefined);
    try {
      set(
        await api<Job>("quantum/jobs", "POST", {
          items,
          start: 2015,
          end: 2024,
        }),
      );
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <details>
      <summary>Quantum · country groups</summary>
      <p>
        Group {items.join(", ")} using QAOA Max-Cut on shared life expectancy
        data from 2015–2024. Pick a simulator group to replace the current care
        selection for this game.
      </p>
      <button onClick={run} disabled={busy || pending}>
        {pending ? job.status : "Run QAOA"}
      </button>
      {(error || job?.error) && <p role="alert">{error || job?.error}</p>}
      {job?.simulator && (
        <>
          <p>
            Local simulator · {(100 * job.simulator.ratio).toFixed(1)}% of exact
            cut
          </p>
          {job.simulator.groups.map((group, i) => (
            <button key={i} onClick={() => apply(group)}>
              Care for {group.join(", ")}
            </button>
          ))}
        </>
      )}
    </details>
  );
}
export function Interventions({
  game,
  selected,
  policy,
  change,
}: {
  game: Game;
  selected: string;
  policy: Policy;
  change: (p: Policy) => void;
}) {
  const [days, horizon] = useState(7);
  const account = useAccount();
  const name = places.find((p) => p.id === selected)!.name;
  const baseline = forecast(game, noMeasures, days);
  const scenario = forecast(game, policy, days);
  return (
    <section className="measures">
      <span className="world-game-eyebrow">INTERVENTIONS · {name}</span>
      <p>
        Select any country on the map. Measures stay active until you switch
        them off.
      </p>
      {(["closed", "care"] as const).map((key) => {
        const codes = policy[key];
        const enabled = codes.includes(selected);
        return (
          <div key={key}>
            <button
              aria-pressed={enabled}
              disabled={game.status !== "playing"}
              onClick={() =>
                change({
                  ...policy,
                  [key]: enabled
                    ? codes.filter((c) => c !== selected)
                    : [...codes, selected],
                })
              }
            >
              {key === "closed" ? "Close borders" : "Health response"} ·{" "}
              {enabled ? "On" : "Off"}
            </button>
            <small>
              {key === "closed" ? "Blocks all travel" : "Halves local growth"} ·{" "}
              {codes.join(", ") || "None"}
            </small>
          </div>
        );
      })}
      {game.status === "playing" && (
        <>
          <details open>
            <summary>Compare scenarios</summary>
            <p>
              Same starting state and saved points each turn. Each run stops
              when the game ends.
            </p>
            <select
              aria-label="Comparison days"
              value={days}
              onChange={(e) => horizon(+e.target.value)}
            >
              {[3, 7, 14].map((n) => (
                <option key={n} value={n}>
                  {n} days
                </option>
              ))}
            </select>
            <table>
              <thead>
                <tr>
                  <th>Scenario</th>
                  <th>Day</th>
                  <th>Reached</th>
                  <th>Mean spread</th>
                  <th>Travelers / day</th>
                </tr>
              </thead>
              <tbody>
                {[baseline, scenario].map((run, i) => {
                  const last = run.at(-1)!;
                  return (
                    <tr key={i}>
                      <td>{i ? "With measures" : "Baseline"}</td>
                      <td>{last.day}</td>
                      <td>{last.reached}</td>
                      <td>{last.average}%</td>
                      <td>{last.travelers}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <button onClick={() => change(noMeasures)}>Clear measures</button>
          </details>
          {account.role === "admin" && (
            <QuantumGroups
              origin={game.origin}
              apply={(care) => change({ ...policy, care })}
            />
          )}
        </>
      )}
    </section>
  );
}
