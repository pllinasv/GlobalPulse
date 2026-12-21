export type Point = {
  country: string;
  all?: boolean;
  lat: number;
  lng: number;
};
const palette = [
  "#ffb35a",
  "#55e5d3",
  "#88bfff",
  "#f38d7d",
  "#bfa2ff",
  "#d0df83",
];
export function rankColor(rank: number) {
  return palette[rank] ?? "#55c7c4";
}
