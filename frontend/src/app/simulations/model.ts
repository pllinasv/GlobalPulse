import { segrePaths, seuVellaCenter } from "./lleida-city.ts";

export const width = 64,
  height = 38,
  limit = 60;
export const defaults = {
  outbreak: { Transmission: 55, "Contact reduction": 15, "Recovery time": 5 },
  wildfire: {
    Dryness: 70,
    "Wind strength": 35,
    "Wind from": 270,
    "Uphill slope": 20,
    Suppression: 10,
  },
};
export type Mode = keyof typeof defaults;
export type Settings = Record<string, number>;
export type Conditions = {
  temperature_c: number;
  humidity_pct: number;
  precipitation_mm: number;
  wind_kmh: number;
  wind_from_deg: number;
  published: string;
};

// Illustrative controls only. Humidity is a proxy for dryness, not fuel moisture.
export function applyConditions(settings: Settings, current: Conditions): Settings {
  const clamp = (n: number) => Math.round(Math.max(0, Math.min(100, n)));
  return {
    ...settings,
    Dryness: clamp(100 - current.humidity_pct + (current.temperature_c - 20) / 2 - 10 * current.precipitation_mm),
    "Wind strength": clamp(current.wind_kmh * 2),
    "Wind from": Math.round(current.wind_from_deg) % 360,
  };
}

export function noise(i: number, t = 0) {
  const n = Math.sin(i * 37.31 + t * 17.53) * 43758.5453;
  return n - Math.floor(n);
}
function makeTerrain(landAt: (x: number, y: number, i: number) => boolean) {
  return Array.from({ length: width * height }, (_, i) => {
    const x = i % width,
      y = Math.floor(i / width);
    const land = landAt(x, y, i);
    const slope = Math.sin(x * 0.18) + Math.cos(y * 0.31);
    const neighbors: number[] = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (
          (dx || dy) &&
          x + dx >= 0 &&
          x + dx < width &&
          y + dy >= 0 &&
          y + dy < height
        )
          neighbors.push(i + dx + dy * width);
      }
    return { x, y, land, slope, neighbors };
  });
}

const riverSegments = segrePaths.flatMap((path) =>
  path.slice(1).map((point, i) => [path[i], point] as const),
);
function nearRiver(x: number, y: number) {
  return riverSegments.some(([[x1, y1], [x2, y2]]) => {
    const px = x * 10 + 5,
      py = y * 10 + 5,
      dx = x2 - x1,
      dy = y2 - y1;
    const t = Math.max(
      0,
      Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)),
    );
    return (px - x1 - t * dx) ** 2 + (py - y1 - t * dy) ** 2 <= 36;
  });
}
export const terrain = makeTerrain((x, y) => !nearRiver(x, y));

export const fictionalTerrain = makeTerrain((x, y, i) => {
  const coast =
    Math.hypot((x - 32) / 28, (y - 19) / 16) +
    0.09 * Math.sin(x * 0.48 + y * 0.2) +
    0.08 * Math.cos(y * 0.68 - x * 0.18) +
    noise(i) * 0.055;
  return coast < 1 && Math.hypot(x - 43, (y - 15) * 1.5) > 3.6;
});
// Positive values count down active turns. -1 is recovered or burned.
export function simulate(mode: Mode, settings: Settings) {
  const fire = mode === "wildfire";
  // Meteorological bearings point to the origin. Screen y increases southward.
  const angle = (settings["Wind from"] * Math.PI) / 180;
  const windX = fire ? -Math.sin(angle) * settings["Wind strength"] / 100 : 0;
  const windY = fire ? Math.cos(angle) * settings["Wind strength"] / 100 : 0;
  const map = fire ? terrain : fictionalTerrain;
  const duration = fire ? 3 : settings["Recovery time"];
  const ignition = fire
    ? { x: seuVellaCenter[0] / 10, y: seuVellaCenter[1] / 10 }
    : { x: 29, y: 19 };
  let cells = map.map(({ x, y, land }) =>
    land && Math.hypot(x - ignition.x, y - ignition.y) <= 1
      ? duration
      : 0,
  );
  const frames = [];
  for (let t = 0; t <= limit; t++) {
    let active = 0,
      finished = 0,
      untouched = 0;
    cells.forEach((v, i) => {
      if (!map[i].land) return;
      if (v > 0) active++;
      else if (v < 0) finished++;
      else untouched++;
    });
    frames.push({ cells, active, finished, untouched });
    if (!active) break;
    const next = cells.slice();
    cells.forEach((v, i) => {
      if (v <= 0) return;
      next[i] = v === 1 ? -1 : v - 1;
      const origin = map[i];
      for (const j of origin.neighbors) {
        const target = map[j];
        if (!target.land || next[j] !== 0) continue;
        const chance = fire
          ? ((0.32 * settings.Dryness) / 100) *
            (1 - settings.Suppression / 100) *
            Math.max(0, 1 + (target.x - origin.x) * windX + (target.y - origin.y) * windY) *
            (1 +
              ((target.slope - origin.slope) * settings["Uphill slope"]) / 50)
          : ((0.23 * settings.Transmission) / 100) *
            (1 - settings["Contact reduction"] / 100);
        if (noise(i * terrain.length + j, t) < chance) next[j] = duration;
      }
    });
    cells = next;
  }
  return frames;
}

export function demos(mode: Mode): { name: string; settings: Settings }[] {
  const base = defaults[mode];
  return mode === "outbreak"
    ? [
        {
          name: "Reduced contact",
          settings: { ...base, "Contact reduction": 45 },
        },
        { name: "Shorter recovery", settings: { ...base, "Recovery time": 3 } },
      ]
    : [
        {
          name: "Stronger suppression",
          settings: { ...base, Suppression: 45 },
        },
        { name: "Damp forest", settings: { ...base, Dryness: 45 } },
      ];
}
