export type Point = { country: string; lat: number; lng: number };
const palette = [
  "#a45b3c",
  "#58734b",
  "#b18b36",
  "#53717b",
  "#7d6a86",
  "#986f58",
];
export function rankColor(rank: number) {
  return palette[rank] ?? "#71816c";
}
