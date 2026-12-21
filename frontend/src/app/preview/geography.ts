import { geoBounds, geoContains, geoGraticule, geoNaturalEarth1, geoPath } from "d3-geo";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import world from "world-atlas/countries-110m.json";

const atlas = world as unknown as Topology<{
  countries: GeometryCollection<{ name: string }>;
}>;
const collection = {
  ...atlas.objects.countries,
  geometries: atlas.objects.countries.geometries.filter(
    (g) => g.id !== "010",
  ),
};
const countries = feature(atlas, collection);
export const width = 1440,
  height = 740;
export const project = geoNaturalEarth1().fitExtent(
  [
    [18, 24],
    [width - 18, height - 24],
  ],
  countries,
);
const path = geoPath(project);
export const grid = path(
  geoGraticule()
    .step([15, 15])
    .extent([
      [-180, -60],
      [180, 85],
    ])(),
)!;
export const coast = path(mesh(atlas, collection, (a, b) => a === b))!;
export const shape = countries.features
  .map((f) => {
    const [[x1, y1], [x2, y2]] = path.bounds(f);
    return {
      name: f.properties.name,
      d: path(f)!,
      center: path.centroid(f),
      size: Math.min(x2 - x1, y2 - y1),
    };
  })
  .sort((a, b) => b.size - a.size);

// A coarse atlas can leave coastal pixels outside the simplified polygons.
const regions = countries.features.map((country) => ({
  country,
  bounds: geoBounds(country),
}));
export function locationName(lng: number, lat: number) {
  const match = regions.find(({ country, bounds: [[west, south], [east, north]] }) =>
    lat >= south && lat <= north &&
    (west <= east ? lng >= west && lng <= east : lng >= west || lng <= east) &&
    geoContains(country, [lng, lat]),
  );
  return match?.country.properties.name ?? "Unassigned";
}
