import { test } from "node:test";
import assert from "node:assert/strict";
import {
  metricExplainers, focusWindow, passiveInsights, glanceLines, shiftKey, EXPLAIN,
} from "../src/engine.js";

const TODAY = "2026-12-15";
const day = (offset, extra = {}) => ({
  date: shiftKey(TODAY, offset), score: 70, hrv: 60, rhr: 55, sleepHours: 7.5,
  sleepQuality: 7, sleepQualityRatedOn: shiftKey(TODAY, offset),
  energy: 4, ratedOn: shiftKey(TODAY, offset),
  bedTime: "23:00", wakeTime: "06:30", ...extra,
});
const history = (n, fn = (o) => day(o)) => Array.from({ length: n }, (_, i) => fn(i - n));
const row = (rows, key) => rows.find((r) => r.key === key);

/* ---------- Metric explainers ---------- */

test("explainers: today vs 7 days ago and vs previous-30-day average", () => {
  const h = history(30);
  const rows = metricExplainers(h, TODAY, { score: 82, hrv: 72, rhr: 52, sleepHours: 8.4 });
  const hrv = row(rows, "hrv");
  assert.equal(hrv.value, 72);
  assert.equal(hrv.weekAgo, 60);
  assert.equal(hrv.delta7, 12);
  assert.equal(hrv.avg30, 60);
  assert.equal(hrv.delta30, 12);
  assert.equal(hrv.days30, 30);
  assert.equal(hrv.verdict, "good");
  assert.match(hrv.meaning, /biến thiên nhịp tim/);
  assert.match(hrv.todayLine, /trên mức thường/);
  assert.equal(row(rows, "score").verdict, "good");
  assert.equal(row(rows, "rhr").verdict, "good"); // lower resting HR is better
  assert.equal(row(rows, "sleepHours").delta30, 0.9);
});

test("explainers: watch verdicts when readings fall below the owner's normal", () => {
  const rows = metricExplainers(history(30), TODAY, { score: 55, hrv: 50, rhr: 60, sleepHours: 6.5 });
  assert.equal(row(rows, "score").verdict, "watch");
  assert.equal(row(rows, "hrv").verdict, "watch");
  assert.equal(row(rows, "rhr").verdict, "watch");
  assert.equal(row(rows, "sleepHours").verdict, "watch");
});

test("explainers: sparse history says not enough data, never a fake delta", () => {
  const rows = metricExplainers(history(3), TODAY, { hrv: 65 });
  const hrv = row(rows, "hrv");
  assert.equal(hrv.value, 65);
  assert.equal(hrv.delta7, null); // no day exactly 7 days ago
  assert.equal(hrv.avg30, null); // fewer than EXPLAIN.minDays30 prior days
  assert.equal(hrv.delta30, null);
  assert.equal(hrv.verdict, null);
  assert.equal(hrv.enough, false);
  assert.ok(hrv.meaning.length > 0); // the definition still shows
});

test("explainers: override days and carried-over ratings are excluded", () => {
  const h = history(30, (o) => day(o, o === -7 ? { override: "ill", hrv: 30 } : {}));
  const rows = metricExplainers(h, TODAY, {
    hrv: 60,
    sleepQuality: 9, sleepQualityRatedOn: shiftKey(TODAY, -3), ratedOn: shiftKey(TODAY, -3),
    energy: 5,
  });
  assert.equal(row(rows, "hrv").delta7, null); // ill day 7 days ago does not count
  assert.equal(row(rows, "hrv").days30, 29);
  assert.equal(row(rows, "sleepQuality").value, null); // stale rating, not rated today
  assert.equal(row(rows, "energy").value, null);
});

test("explainers: ratings count on the day they were rated", () => {
  const rows = metricExplainers(history(30), TODAY, {
    sleepQuality: 9, sleepQualityRatedOn: TODAY, energy: 5, ratedOn: TODAY,
  });
  assert.equal(row(rows, "sleepQuality").value, 9);
  assert.equal(row(rows, "sleepQuality").verdict, "good");
  assert.equal(row(rows, "energy").value, 5);
  assert.equal(row(rows, "energy").verdict, "good");
});

/* ---------- Focus window ---------- */

test("focus window: estimate from wake times, labelled with its basis", () => {
  const f = focusWindow(history(30), TODAY, {});
  assert.equal(f.status, "estimate");
  assert.equal(f.basis, "sleep");
  assert.equal(f.peak.start, "08:30"); // median wake 06:30 + 2 h
  assert.equal(f.peak.end, "11:30");
  assert.match(f.line, /Ước tính/);
  assert.match(f.line, /06:30/);
});

test("focus window: later chronotype shifts the peak later", () => {
  const early = focusWindow(history(30), TODAY, { chronotypeMin: 180, chronotypeType: "earlier" });
  const late = focusWindow(history(30), TODAY, { chronotypeMin: 330, chronotypeType: "later" });
  assert.ok(late.peak.start > early.peak.start);
});

test("focus window: not enough wake data is explicit", () => {
  const f = focusWindow(history(3), TODAY, {});
  assert.equal(f.status, "not-enough");
  assert.equal(f.needed, EXPLAIN.focusMinWakeDays);
  assert.match(f.line, /Chưa đủ dữ liệu/);
});



/* ---------- Passive insights: existing data only, no extra questions ---------- */

test("passive insights: sleep, training, busy and weekend patterns with numbers", () => {
  // 40 days: long sleep scores high, short sleep scores low; long training
  // and busy days precede worse mornings; weekends wake 90 min later.
  const h = history(40, (o) => {
    const date = shiftKey(TODAY, o);
    const weekend = ["sat", "sun"].includes(new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short" }).toLowerCase().slice(0, 3));
    const longSleep = o % 2 === 0;
    return day(o, {
      sleepHours: longSleep ? 8.2 : 6.4,
      score: longSleep ? 84 : 58,
      wakeTime: weekend ? "08:00" : "06:30",
      session: { type: "strength", minutes: o % 3 === 0 ? 60 : 25 },
      busy: o % 4 === 0 ? [{ start: 540, end: 1020 }] : [{ start: 540, end: 600 }],
    });
  });
  const insights = passiveInsights(h, TODAY);
  const keys = insights.map((x) => x.key);
  assert.ok(keys.includes("sleep-length"));
  assert.ok(keys.includes("best-days"));
  const sleep = insights.find((x) => x.key === "sleep-length");
  assert.match(sleep.evidence, /ngày/);
  assert.match(sleep.line, /7,5 giờ/);
  for (const x of insights) {
    assert.ok(x.n >= EXPLAIN.insightMinEach * 2);
    assert.ok(!/Shortcut|chấm|câu hỏi/.test(x.line), x.line);
  }
});

test("passive insights: sparse data is honest, asks for nothing", () => {
  const insights = passiveInsights(history(3), TODAY);
  assert.equal(insights.length, 1);
  assert.equal(insights[0].key, "not-enough");
  assert.match(insights[0].line, /Chưa đủ dữ liệu/);
  assert.match(insights[0].line, /không cần làm gì thêm/);
});

test("focus window: inference only, never asks for ratings", () => {
  const f = focusWindow(history(30), TODAY, {});
  assert.equal(f.status, "estimate");
  assert.ok(!/Shortcut|chấm/.test(f.line));
  const sparse = focusWindow(history(2), TODAY, {});
  assert.equal(sparse.status, "not-enough");
  assert.ok(!/Shortcut|chấm/.test(sparse.line));
});

/* ---------- Glance lines for the bento tiles ---------- */

test("glance: short state plus implication per metric, below/near/above", () => {
  const below = glanceLines(history(30), TODAY, { score: 55, hrv: 51, rhr: 60, sleepHours: 6.5 });
  assert.equal(below.hrv, "Dưới mức thường: cơ thể còn mệt, tránh tập tối đa hôm nay.");
  assert.match(below.rhr, /Cao hơn mức thường/);
  assert.match(below.sleepHours, /Ngủ thiếu/);
  assert.match(below.score, /Dưới mức thường/);
  const near = glanceLines(history(30), TODAY, { score: 70, hrv: 60, rhr: 55, sleepHours: 7.5 });
  assert.match(near.hrv, /Quanh mức thường/);
  assert.match(near.rhr, /Quanh mức thường/);
  assert.match(near.sleepHours, /quanh mức thường/);
  const above = glanceLines(history(30), TODAY, { score: 82, hrv: 72, rhr: 52, sleepHours: 8.4 });
  assert.match(above.hrv, /Trên mức thường: hồi phục tốt/);
  assert.match(above.rhr, /Thấp hơn mức thường/);
  assert.match(above.sleepHours, /dài hơn mức thường/);
  for (const lines of [below, near, above]) {
    for (const line of Object.values(lines)) {
      assert.ok(line.length <= 80, line); // fits 2 lines in a tile
      assert.ok(!line.includes("\u2014"), line);
    }
  }
});

test("glance: sparse data is honest, no fabricated verdict", () => {
  const lines = glanceLines(history(3), TODAY, { hrv: 51 });
  assert.equal(lines.hrv, "Chưa đủ dữ liệu để kết luận.");
  assert.equal(lines.rhr, "Chưa đủ dữ liệu để kết luận.");
});
