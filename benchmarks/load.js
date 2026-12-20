import http from "k6/http";
import { sleep, fail } from "k6";
import { Trend, Rate, Counter } from "k6/metrics";
const base = "http://api:8000/api";
const names = ["global-summary", "trends"];
const metrics = names.map((name, i) => ({
  latency: new Trend("latency" + i, true),
  errors: new Rate("errors" + i),
  requests: new Counter("requests" + i),
}));
export const options = {
  vus: Number(__ENV.VUS),
  duration: "60s",
  summaryTrendStats: ["med", "p(95)"],
  thresholds: { errors0: ["rate<0.01"], errors1: ["rate<0.01"] },
};
export function setup() {
  const data = {
    email: "load" + Date.now() + "@example.org",
    password: crypto.randomUUID(),
  };
  const headers = { "Content-Type": "application/json" };
  if (
    http.post(
      base + "/auth/register",
      JSON.stringify({ ...data, name: "Load test" }),
      { headers },
    ).status !== 201
  )
    fail("Registration failed");
  const res = http.post(base + "/auth/login", JSON.stringify(data), {
    headers,
  });
  if (res.status !== 200) fail("Login failed");
  return {
    headers: { Authorization: "Bearer " + res.json("access_token") },
    id: res.json("user.id"),
  };
}
export default function (user) {
  names.forEach((name, i) => {
    const r = http.get(base + "/analytics/" + name, { headers: user.headers });
    metrics[i].latency.add(r.timings.duration);
    metrics[i].errors.add(r.status !== 200);
    metrics[i].requests.add(1);
  });
  sleep(0.4);
}
export function teardown(user) {
  http.del(base + "/users/" + user.id, null, { headers: user.headers });
}
export function handleSummary(data) {
  return {
    stdout:
      JSON.stringify(
        names.map((name, i) => ({
          endpoint: name,
          vus: Number(__ENV.VUS),
          ...data.metrics["latency" + i]?.values,
          errors: data.metrics["errors" + i]?.values.rate,
          requests: data.metrics["requests" + i]?.values.count,
        })),
      ) + "\n",
  };
}
