export type Point = { country: string; lat: number; lng: number };
const palette = [
  "#ffb464",
  "#72efce",
  "#fd8299",
  "#aed4ff",
  "#ffd97c",
  "#caadff",
];
export function rankColor(rank: number) {
  return palette[rank] ?? "#9ec7c3";
}
