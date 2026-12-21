import test from "node:test";
import assert from "node:assert/strict";
import {
  simulate,
  defaults,
  demos,
  limit,
  terrain,
  fictionalTerrain,
} from "../src/app/simulations/model.ts";

for (const [mode, settings] of Object.entries(defaults)) {
  const map = mode === "wildfire" ? terrain : fictionalTerrain;
  const initial = mode === "wildfire" ? 4 : 5;
  test(mode + " repeats exactly and preserves the land population", () => {
    const frames = simulate(mode, settings);
    assert.deepEqual(frames, simulate(mode, settings));
    const total = map.filter((tile) => tile.land).length;
    assert.equal(frames[0].active, initial);
    assert.ok(frames[1].active > initial);
    for (const [t, f] of frames.entries()) {
      assert.equal(f.active + f.finished + f.untouched, total);
      assert.ok(f.cells.every((v, i) => map[i].land || v === 0));
      if (t) assert.ok(f.finished >= frames[t - 1].finished);
    }
    assert.ok(frames.length === limit + 1 || frames.at(-1).active === 0);
  });
  test(mode + " with spread blocked ends at the original cells", () => {
    const block =
      mode === "outbreak" ? { "Contact reduction": 100 } : { Suppression: 100 };
    const frames = simulate(mode, { ...settings, ...block });
    assert.equal(frames.length, mode === "outbreak" ? 6 : 4);
    assert.equal(frames.at(-1).finished, initial);
    assert.equal(frames.at(-1).active, 0);
  });
}

for (const mode of Object.keys(defaults)) {
  test(
    mode + " demos isolate a single change and reach the comparison turn",
    () => {
      const base = simulate(mode, defaults[mode]);
      for (const preset of demos(mode)) {
        const changed = Object.keys(preset.settings).filter(
          (key) => preset.settings[key] !== defaults[mode][key],
        );
        assert.equal(changed.length, 1);
        const frames = simulate(mode, preset.settings);
        assert.ok(frames.length > 20);
        assert.notDeepEqual(frames[20].cells, base[20].cells);
      }
    },
  );
}

test("the Lleida fire starts in the four cells around Seu Vella", () => {
  const [start] = simulate("wildfire", defaults.wildfire);
  const ignition = terrain
    .filter((_, i) => start.cells[i] > 0)
    .map(({ x, y }) => [x, y]);
  assert.deepEqual(ignition, [
    [31, 18],
    [32, 18],
    [31, 19],
    [32, 19],
  ]);
});
