export type Notice = {
  title: string;
  country: string;
  source: string;
  published?: string;
  url: string;
};
export type Watch = { layer: number; country: string; seen: string[] };
export function eventId(r: Notice) {
  return JSON.stringify([r.url, r.published, r.title]);
}
export function watched(rule: Watch, entries: Notice[]) {
  return entries.filter((r) => !rule.country || r.country === rule.country);
}
export function unseen(rule: Watch, entries: Notice[]) {
  const known = new Set(rule.seen);
  return watched(rule, entries).filter((r) => !known.has(eventId(r)));
}
export const fields = [
  "country",
  "title",
  "source",
  "published",
  "url",
] as const;
export function csv(rows: Notice[]) {
  function cell(text = "") {
    const value = /^\s*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + value.replaceAll('"', '""') + '"';
  }
  return [
    fields.join(","),
    ...rows.map((row) => fields.map((k) => cell(row[k])).join(",")),
  ].join("\r\n");
}
