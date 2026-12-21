"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "./Session";
import { Search, X } from "lucide-react";
type Result = { title: string; url: string; detail: string };
const pages: Result[] = [
  { title: "Live map", url: "/", detail: "Atlas" },
  { title: "Dashboard", url: "/dashboard", detail: "Analytics" },
  { title: "World outbreak", url: "/simulations", detail: "Simulations" },
  {
    title: "Forest fire",
    url: "/simulations?mode=wildfire",
    detail: "Simulations",
  },
  ...["Outbreaks", "Life expectancy", "Events", "Hotspots"].map(
    (title, index) => ({ title, url: "/?layer=" + index, detail: "Layer" }),
  ),
];
export default function SearchDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, set] = useState("");
  const [results, update] = useState<Result[]>([]);
  const [status, message] = useState("");
  const [active, pick] = useState(0);
  useEffect(() => {
    let request = 0;
    async function show() {
      const current = ++request;
      set("");
      pick(0);
      dialog.current?.showModal();
      message("Searching feeds…");
      type Item = { country: string; title: string; source: string };
      const [health, events] = await Promise.allSettled([
        api<{ countries: { name: string }[]; reports: Item[] }>("reports"),
        api<Record<"news" | "disasters" | "earthquakes", Item[]>>("events"),
      ]);
      if (request !== current) return;
      const entries: Result[] = [];
      function add(item: Item, layer: number) {
        const title = item.title.replace(/<[^>]+>/g, "");
        entries.push({
          title,
          detail: [item.country, item.source].filter(Boolean).join(" · "),
          url: "/?layer=" + layer + "&q=" + encodeURIComponent(title),
        });
      }
      if (health.status === "fulfilled") {
        for (const country of health.value.countries)
          entries.push({
            title: country.name,
            detail: "Country · Life expectancy",
            url: "/?layer=1&q=" + encodeURIComponent(country.name),
          });
        health.value.reports.forEach((item) => add(item, 0));
      }
      if (events.status === "fulfilled") {
        const e = events.value;
        [...e.disasters, ...e.news, ...e.earthquakes].forEach((item) =>
          add(item, 2),
        );
      }
      update(entries);
      message(
        health.status === "rejected" || events.status === "rejected"
          ? "Some feeds are unavailable"
          : "",
      );
    }
    function key(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else void show();
      }
    }
    window.addEventListener("keydown", key);
    window.addEventListener("atlas-search", show);
    return () => {
      request++;
      window.removeEventListener("keydown", key);
      window.removeEventListener("atlas-search", show);
    };
  }, []);
  const matches = [...pages, ...results]
    .filter((r) =>
      (r.title + " " + r.detail)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .slice(0, 30);
  return (
    <dialog
      ref={dialog}
      className="atlas-dialog"
      aria-label="Global search"
      onClose={() => set("")}
    >
      <div className="dialog-row">
        <Search />
        <input
          autoFocus
          placeholder="Search pages, countries and events"
          aria-label="Global search"
          value={query}
          onChange={(e) => {
            set(e.target.value);
            pick(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && matches[active])
              location.assign(matches[active].url);
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const n = Math.max(
                0,
                Math.min(
                  matches.length - 1,
                  active + (e.key === "ArrowUp" ? -1 : 1),
                ),
              );
              pick(n);
              dialog.current
                ?.querySelectorAll("a")
                [n]?.scrollIntoView({ block: "nearest" });
            }
          }}
        />
        <button
          aria-label="Close global search"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
      </div>
      {status && <p>{status}</p>}
      {!status && !matches.length && <p>No results</p>}
      {matches.map((r, j) => (
        <a href={r.url} key={j} aria-current={j === active}>
          {r.title}
          <small>{r.detail}</small>
        </a>
      ))}
    </dialog>
  );
}
