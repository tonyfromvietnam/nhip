import { test } from "node:test";
import assert from "node:assert/strict";
import {
  metricExplainers, focusWindow, parseSyncHash, applyYesterday, shiftKey, EXPLAIN,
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

test("focus window: 10 paired focus ratings replace the estimate", () => {
  const h = history(14, (o) => day(o, { focusAm: 5, focusPm: 3 }));
  const f = focusWindow(h, TODAY, {});
  assert.equal(f.status, "rated");
  assert.equal(f.better, "morning");
  assert.equal(f.am, 5);
  assert.equal(f.pm, 3);
  assert.match(f.line, /buổi sáng/);
});

test("focus ratings: fam/fpm parse from the sync link onto yesterday", () => {
  const synced = parseSyncHash("#hrv=60&rhr=55&sleep=7.5&fam=4&fpm=2");
  assert.equal(synced.yesterday.focusAm, 4);
  assert.equal(synced.yesterday.focusPm, 2);
  const h = applyYesterday(history(5), TODAY, synced.yesterday, null, 123);
  const yesterday = h.find((d) => d.date === shiftKey(TODAY, -1));
  assert.equal(yesterday.focusAm, 4);
  assert.equal(yesterday.focusPm, 2);
  // out-of-range ratings are dropped, not stored
  assert.equal(parseSyncHash("#fam=9&fpm=0"), null);
});
