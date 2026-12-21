import test from "node:test";
import assert from "node:assert/strict";
import { csv, eventId, unseen } from "../src/app/preview/analysis.ts";
const item = {
  title: '=SUM("3",4)',
  country: "Spain",
  source: "WHO",
  published: "2026-01-03",
  url: "https://example.org",
};
test("exports preserve CSV quotes and neutralize spreadsheet formulas", () => {
  assert.equal(
    csv([item]).split("\r\n")[1],
    `"Spain","'=SUM(""3"",4)","WHO","2026-01-03","https://example.org"`,
  );
});
test("alerts exclude previously seen and unrelated records", () => {
  const fresh = { ...item, published: "2026-01-10" };
  assert.deepEqual(
    unseen({ layer: 0, country: "Spain", seen: [eventId(item)] }, [
      item,
      { ...fresh, country: "Italy" },
      fresh,
    ]),
    [fresh],
  );
});
