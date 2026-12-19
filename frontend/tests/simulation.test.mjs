import test from "node:test";
import assert from "node:assert/strict";
import {
  simulate,
  defaults,
  demos,
  limit,
  terrain,
} from "../src/app/simulations/model.ts";

for (const [mode, settings] of Object.entries(defaults)) {
  test(mode + " repeats exactly and preserves the land population", () => {
    const frames = simulate(mode, settings);
    assert.deepEqual(frames, simulate(mode, settings));
    const total = terrain.filter((tile) => tile.land).length;
    assert.equal(frames[0].active, 5);
    assert.ok(frames[1].active > 5);
    for (const [t, f] of frames.entries()) {
      assert.equal(f.active + f.finished + f.untouched, total);
      assert.ok(f.cells.every((v, i) => terrain[i].land || v === 0));
      if (t) assert.ok(f.finished >= frames[t - 1].finished);
    }
    assert.ok(frames.length === limit + 1 || frames.at(-1).active === 0);
  });
  test(mode + " with spread blocked ends at the original five cells", () => {
    const block =
      mode === "outbreak" ? { "Contact reduction": 100 } : { Suppression: 100 };
    const frames = simulate(mode, { ...settings, ...block });
    assert.equal(frames.length, mode === "outbreak" ? 6 : 4);
    assert.equal(frames.at(-1).finished, 5);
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
