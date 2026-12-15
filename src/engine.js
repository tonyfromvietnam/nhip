/* =========================================================================
   Nhịp recovery engine - pure functions, no React. Run tests with `npm test`.

   Data flow:
   Helio Strap → Zepp → Apple Health → iOS Shortcut → Nhịp (#hrv=…&rhr=…&sleep=…)
   → history (on device) → rolling baselines → score → archetype → directions + plan
   ========================================================================= */

import { clamp01, round1, dateKey, shiftKey, isNum, isHHMM, isWeekend, toMin, fromMin } from "./engine/util.js";
import { dataConfidence, OVERRIDE_LABELS } from "./engine/confidence.js";
import {
  plannedSession, wakeFor, avgBedtime7, targetBedtime, eveningCutoffs,
  dailyFocus, factContext, factOfTheDay, applyBriefToSchedule, isHardSession,
} from "./engine/brief.js";
import { hrvTrend, rhrRun, trainingDecision, applyDecision, LOAD } from "./engine/load.js";
import { baselineNights, chronotypeShiftMin } from "./engine/learning.js";
import { zoneMinutes, autoSession, hrLoadSummary, personalMaxHr, activityVitals, addEasyWalk, spo2Status, sleepStages } from "./engine/strap.js";
import { buildSession, mobilityExtras, isStrengthDay, dayTypeOf, formatDose } from "./engine/exercises.js";
import { parseBusy, fitScheduleToCalendar, weatherNotes, weatherSummary, dataFreshness } from "./engine/calendar.js";
import { dailyDirectives, wakeTomorrow, coffeeCutoff, dinnerFinish } from "./engine/directives.js";

export { dateKey, shiftKey };
export * from "./engine/util.js";
export * from "./engine/confidence.js";
export * from "./engine/brief.js";
export * from "./engine/load.js";
export * from "./engine/learning.js";
export * from "./engine/strap.js";
export * from "./engine/exercises.js";
export * from "./engine/ingest.js";
export * from "./engine/coach.js";
export * from "./engine/calendar.js";
export * from "./engine/directives.js";
export * from "./engine/analysis.js";
export * from "./engine/liveday.js";
export * from "./engine/explain.js";

export const SLEEP_TARGET_H = 8;
export const BASELINE_WINDOW_DAYS = 30;
export const BASELINE_MIN_DAYS = 5;
export const HISTORY_MAX_DAYS = 730; // two years: enough for sleep need, chronotype, seasons and experiments

/* ---------- 1. Apple Health sync link ----------
   The Shortcut opens …/#hrv=58&rhr=54&sleep=26640
   Everything after # stays on the phone; it is never sent to a server.
   Sleep is accepted in hours, minutes or seconds and normalised to hours. */
export function parseSyncHash(hash) {
  if (!hash || hash.length < 2) return null;
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const num = (k) => {
    const raw = params.get(k);
    if (raw == null || raw === "") return null;
    const n = parseFloat(raw.replace(",", ".").replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? n : null;
  };

  const out = {};
  const hrv = num("hrv");
  if (hrv != null && hrv > 5 && hrv < 300) out.hrv = Math.round(hrv);
  const rhr = num("rhr");
  if (rhr != null && rhr > 25 && rhr < 120) out.rhr = Math.round(rhr);
  let sleep = num("sleep");
  if (sleep != null) {
    if (sleep > 1440) sleep /= 3600; // seconds
    else if (sleep > 24) sleep /= 60; // minutes
    if (sleep >= 1 && sleep <= 14) out.sleepHours = round1(sleep);
  }
  const sq = num("sq");
  if (sq != null && sq >= 1 && sq <= 10) out.sleepQuality = Math.round(sq);

  // v2: how HRV was measured, and the main sleep block
  const hrvn = num("hrvn");
  if (hrvn != null && hrvn >= 0 && hrvn <= 50) out.hrvCount = Math.round(hrvn);
  if (params.has("hw")) out.hrvWindow = params.get("hw") === "o" ? "overnight" : "24h";
  for (const [k, field] of [["bed", "bedTime"], ["wake", "wakeTime"]]) {
    const m = parseClockParam(params.get(k));
    if (m) out[field] = m;
  }

  // M7: yesterday's activity (stored on yesterday's record) and overnight readings (stored on today's)
  const yesterday = {};
  const counts = (params.get("z") || "").split(",").map((v) => (v.trim() === "" ? NaN : Number(v)));
  const hri = num("hri");
  const zones = counts.length === 5 && counts.every((c) => c >= 0 && c <= 5000) ? zoneMinutes(counts.map(Math.round), hri != null && hri >= 1 && hri <= 600 ? hri : undefined) : null;
  if (zones) yesterday.hrZones = zones;
  const hrmax = num("hrmax");
  if (hrmax != null && hrmax >= 60 && hrmax <= 230) yesterday.hrMax = Math.round(hrmax);
  const st = num("st");
  if (st != null && st >= 0 && st <= 100000) yesterday.steps = Math.round(st);
  const ae = num("ae");
  if (ae != null && ae >= 0 && ae <= 10000) yesterday.activeKcal = Math.round(ae);
  // M13: yesterday's self-rated focus, morning and afternoon-evening (1-5 each).
  // Sent with the next morning sync, stored on yesterday, never carried over.
  for (const [k, field] of [["fam", "focusAm"], ["fpm", "focusPm"]]) {
    const v = num(k);
    if (v != null && v >= 1 && v <= 5) yesterday[field] = Math.round(v);
  }
  if (Object.keys(yesterday).length) out.yesterday = yesterday;

  const overnight = {};
  const pct = (v) => (v != null && v > 0 && v <= 1 ? v * 100 : v); // Health can report oxygen as 0.96
  const spo2 = pct(num("spo2"));
  if (spo2 != null && spo2 >= 70 && spo2 <= 100) overnight.spo2 = round1(spo2);
  const spo2min = pct(num("spo2min"));
  if (spo2min != null && spo2min >= 50 && spo2min <= 100) overnight.spo2Min = Math.round(spo2min);
  const stages = {};
  for (const k of ["deep", "rem", "core"]) {
    let v = num(k);
    if (v != null && v > 900) v /= 60; // seconds
    if (v != null && v >= 0 && v <= 900) stages[k] = Math.round(v);
  }
  if (Object.values(stages).some((v) => v > 0)) overnight.stages = stages;
  if (Object.keys(overnight).length) out.overnight = overnight;

  // M9: today's calendar as busy times only (never titles), a football kick-off, and tomorrow's busy times
  if (params.has("busy")) out.busy = parseBusy(params.get("busy")) ?? [];
  const fb = parseClockParam(params.get("fb"));
  if (fb) out.footballAt = fb;
  if (params.has("busy1")) out.busyTomorrow = parseBusy(params.get("busy1")) ?? [];

  return Object.keys(out).length ? out : null;
}

/* Writes yesterday's strap data (HR zones, max HR, steps, active energy) onto yesterday's record, and turns
   a high-load day into an automatic session. A session someone logged by hand in the old app is left alone. */
export function applyYesterday(history, today, yesterday, profile = null, now = Date.now()) {
  if (!yesterday || !Object.keys(yesterday).length) return history;
  const date = shiftKey(today, -1);
  const prev = history.find((h) => h.date === date);
  const entry = { date, ...yesterday, updatedAt: now };
  if (Array.isArray(yesterday.hrZones) && (!prev?.session || prev.session.auto)) {
    entry.session = autoSession(date, yesterday.hrZones, profile);
    // A logged workout (M8.2) sets the type; heart rate keeps the minutes and load
    if (entry.session && prev?.workout?.dayType) entry.session.type = dayTypeOf(prev.workout.dayType);
  }
  return upsertDay(history, entry);
}

/* "23:12", "2312" or "23.12" → "23:12" */
function parseClockParam(raw) {
  const m = String(raw ?? "").trim().replace(".", ":").match(/^(\d{1,2}):?(\d{2})$/);
  if (!m) return null;
  const s = `${m[1].padStart(2, "0")}:${m[2]}`;
  return isHHMM(s) ? s : null;
}

/* ---------- 1b. Backfill link ----------
   The backfill Shortcut opens …/#history=2026-09-15,58,54,26640;2026-09-16,61,53,25920;…
   Each row: date, HRV (ms), resting HR (bpm), sleep (hours, minutes or seconds).
   Rows with a bad date are dropped; bad or zero values are left empty. */
export function parseBackfillHash(hash) {
  if (!hash || !hash.includes("history=")) return null;
  const raw = new URLSearchParams(hash.replace(/^#/, "")).get("history") || "";
  // Rows: date,hrv,rhr,sleep  [,hrvCount]  [,bed,wake]. The 5+ column BackFill reads HRV overnight only.
  const days = raw.split(/[;\n]/).map((row) => {
    const [rawDate, hrv, rhr, sleep, hrvn, bed, wake] = row.trim().split(",");
    const date = normaliseDate(rawDate);
    if (!date) return null;
    const v2 = hrvn !== undefined ? `&hrvn=${hrvn}&hw=o&bed=${bed ?? ""}&wake=${wake ?? ""}` : "";
    const parsed = parseSyncHash(`#hrv=${hrv ?? ""}&rhr=${rhr ?? ""}&sleep=${sleep ?? ""}${v2}`);
    if (!parsed) return null;
    if (!isNum(parsed.hrv)) { delete parsed.hrvWindow; delete parsed.hrvCount; }
    return Object.keys(parsed).some((k) => ["hrv", "rhr", "sleepHours"].includes(k)) ? { date, ...parsed } : null;
  }).filter(Boolean);
  return days.length ? days : null;
}

/* Shortcuts often ignores the yyyy-MM-dd format and writes its own, so accept the common ones:
   "2026-10-16", "16 Oct 2026", "16 Oct 2026 at 12:00", "16 October 2026" and UK "16/10/2026". */
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export function normaliseDate(raw) {
  const t = (raw || "").trim();
  const p = (n) => String(n).padStart(2, "0");
  const ok = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${p(m)}-${p(d)}` : null);
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{4})/);
  if (m && MONTHS[m[2].toLowerCase()]) return ok(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return ok(+m[3], +m[2], +m[1]);
  return null;
}

/* ---------- 2. History ---------- */
/* Backfilled days only fill gaps: a real check-in is never overwritten. */
export function mergeBackfill(history, days) {
  let out = history;
  for (const d of days) {
    const prev = out.find((h) => h.date === d.date) || {};
    out = upsertDay(out, { ...d, ...prev, date: d.date, source: prev.source || "backfill" });
  }
  return out;
}

/* ---------- 2b. Scoring backfilled days ----------
   Backfill brings readings, not ratings, so a backfilled day can only be scored on the two
   measured parts of the recovery score: sleep duration (35) and HRV & RHR (35). Soreness and
   mental energy stay unknown - the measured 70 is rescaled to 100 and the day is marked
   scoreEstimated, never dressed up as a real check-in score. Baselines are computed as of that
   morning (computeBaselines only reads earlier days), so no future data leaks into a past
   score; the sleep need is today's learned need, a property of the person, not of that
   morning. Days with fewer than BASELINE_MIN_DAYS earlier readings stay unscored: unknown,
   not zero. Estimated days create no decision record - no decision was made that morning. */
export const BACKFILL_SCORE = { sleepWeight: 35, autonomicWeight: 35 };

/* The two measured score parts (sleep duration, HRV/RHR vs baselines) and the score they make
   on their own, rescaled to 100. Shared by backfill scoring (M10.1) and the M12 forecast, so a
   predicted morning is scored exactly like an estimated past day. */
export function measuredScoreParts({ sleepHours, hrv, rhr }, baselines, sleepNeedH = null) {
  if (!(hrv > 0) || !isNum(rhr) || !isNum(sleepHours)) return null;
  if (!baselines || !isNum(baselines.hrv?.lnMean) || !isNum(baselines.rhr?.mean)) return null;
  const need = isNum(sleepNeedH) ? sleepNeedH : SLEEP_TARGET_H;
  const sleep = clamp01(sleepHours / need);
  const hrvZ = (Math.log(hrv) - baselines.hrv.lnMean) / baselines.hrv.lnSd;
  const rhrZ = (rhr - baselines.rhr.mean) / baselines.rhr.sd;
  const autonomic = clamp01((hrvZ + 1.5) / 2.5) * 0.6 + clamp01((1.5 - rhrZ) / 2.5) * 0.4;
  const { sleepWeight: ws, autonomicWeight: wa } = BACKFILL_SCORE;
  return { sleep, autonomic, score: Math.round(((sleep * ws + autonomic * wa) / (ws + wa)) * 100) };
}

export function scoreBackfilledDay(day, history, opts = {}) {
  if (!day || isNum(day.score)) return null;
  const b = computeBaselines(history, day.date, opts.manual);
  if (b.source !== "rolling") return null;
  const parts = measuredScoreParts(day, b, opts.sleepNeedH);
  if (!parts) return null;
  return { ...day, score: parts.score, scoreEstimated: true };
}

/* Score every unscored past day that has the readings for it. Returns the same array when
   nothing changed, so callers can skip the save. */
export function scoreBackfilledDays(history, today, opts = {}) {
  let changed = false;
  const out = history.map((h) => {
    if (h.date >= today) return h;
    const scored = scoreBackfilledDay(h, history, opts);
    if (!scored) return h;
    changed = true;
    return scored;
  });
  return changed ? out : history;
}

export function upsertDay(history, entry) {
  const rest = history.filter((h) => h.date !== entry.date);
  const prev = history.find((h) => h.date === entry.date) || {};
  return [...rest, { ...prev, ...entry }].sort((a, b) => a.date.localeCompare(b.date)).slice(-HISTORY_MAX_DAYS);
}

/* ---------- 3. Rolling baselines ----------
   Mean and spread of the last 30 days, excluding today and days marked ill / high stress.
   HRV is skewed, so its baseline is computed on ln(HRV): `hrv.mean` is the geometric mean (for display),
   `hrv.lnMean` / `hrv.lnSd` drive the z-score. Until 5 days exist, falls back to the manual baselines. */
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const stdev = (xs) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
};
export const LN_SD_FLOOR = 0.05;
export const LN_SD_MANUAL = 0.1;

export function computeBaselines(history, today, manual = {}) {
  const from = shiftKey(today, -BASELINE_WINDOW_DAYS);
  const past = history.filter((h) => h.date < today && h.date >= from && !h.override);
  const lnHrvs = past.map((h) => h.hrv).filter((v) => Number.isFinite(v) && v > 0).map(Math.log);
  const rhrs = past.map((h) => h.rhr).filter(Number.isFinite);

  const hrvRolling = lnHrvs.length >= BASELINE_MIN_DAYS;
  const rhrRolling = rhrs.length >= BASELINE_MIN_DAYS;
  const lnMean = hrvRolling ? mean(lnHrvs) : Number.isFinite(manual.hrvBaseline) && manual.hrvBaseline > 0 ? Math.log(manual.hrvBaseline) : NaN;
  const lnSd = hrvRolling ? Math.max(stdev(lnHrvs), LN_SD_FLOOR) : LN_SD_MANUAL;
  const hrvMean = Math.exp(lnMean);
  const rhrMean = rhrRolling ? mean(rhrs) : manual.rhrBaseline;

  // The 2 nights before today; sleepDebt() adds last night to make 3
  const recentSleep = history
    .filter((h) => h.date > shiftKey(today, -3) && h.date < today && Number.isFinite(h.sleepHours))
    .map((h) => h.sleepHours);

  return {
    source: hrvRolling ? "rolling" : "manual",
    days: lnHrvs.length,
    daysNeeded: Math.max(0, BASELINE_MIN_DAYS - lnHrvs.length),
    hrv: { mean: hrvMean, lnMean, lnSd, sd: hrvMean * lnSd },
    rhr: { mean: rhrMean, sd: rhrRolling ? Math.max(stdev(rhrs), 1.5) : 3 },
    recentSleep,
  };
}

export function sleepDebt(todaySleep, recentSleep, needH = SLEEP_TARGET_H) {
  return round1([todaySleep, ...recentSleep].filter(Number.isFinite).reduce((s, h) => s + Math.max(0, needH - h), 0));
}

/* Sleep quality is stale when it was last actually rated on an earlier day (a no-form sync carried it over) */
export function sleepQualityStale(c, today) {
  const rated = c.sleepQualityRatedOn ?? c.ratedOn;
  return !!(today && rated && rated !== today);
}

/* ---------- 4. Recovery score ----------
   Sleep 35% · HRV & RHR 35% · Soreness 20% · Mental energy 10%
   HRV and RHR are scored as distance from YOUR baseline (z-score), not fixed numbers.
   opts.today lets a stale sleep-quality rating fall back to duration only (still 35 % of the score);
   opts.sleepNeedH uses your learned sleep need instead of the 8 h default. */
export function calculateRecovery(c, b, opts = {}) {
  const need = Number.isFinite(opts.sleepNeedH) ? opts.sleepNeedH : SLEEP_TARGET_H;
  const duration = clamp01(c.sleepHours / need);
  const stale = sleepQualityStale(c, opts.today);
  const sleep = stale || !Number.isFinite(c.sleepQuality) ? duration : duration * 0.5 + (c.sleepQuality / 10) * 0.5;

  const hrvZ = c.hrv > 0 && Number.isFinite(b.hrv.lnMean) ? (Math.log(c.hrv) - b.hrv.lnMean) / b.hrv.lnSd : 0; // higher is better
  const rhrZ = (c.rhr - b.rhr.mean) / b.rhr.sd; // lower is better
  const hrvScore = clamp01((hrvZ + 1.5) / 2.5); // −1.5 SD → 0, +1 SD → 1
  const rhrScore = clamp01((1.5 - rhrZ) / 2.5);
  const autonomic = hrvScore * 0.6 + rhrScore * 0.4;

  // 1 = none, 5 = severe. Ankle/hips count double during sprain rehab.
  const soreness = clamp01((5 - (c.upper + c.lower + c.ankleHip * 2) / 4) / 4);
  const mental = clamp01((c.energy - 1) / 4);

  const parts = [
    { key: "sleep", label: "Sleep", weight: 35, value: sleep },
    { key: "autonomic", label: "HRV & RHR", weight: 35, value: autonomic },
    { key: "soreness", label: "Soreness", weight: 20, value: soreness },
    { key: "mental", label: "Mental energy", weight: 10, value: mental },
  ].map((p) => ({ ...p, points: p.value * p.weight }));

  return {
    score: Math.round(parts.reduce((s, p) => s + p.points, 0)),
    parts,
    sleepQualityStale: stale,
    hrvZ: round1(hrvZ),
    rhrDelta: Math.round(c.rhr - b.rhr.mean),
    hrvPct: Math.round((c.hrv / b.hrv.mean) * 100),
  };
}

export function getArchetype(score) {
  if (score >= 80)
    return { id: "high", label: "HIGH OUTPUT DAY", color: "#22e58b", tint: "rgba(34,229,139,0.12)",
      summary: "Green light. Load heavy, go deep on focus work, chase intensity." };
  if (score >= 50)
    return { id: "balanced", label: "BALANCED FLOW DAY", color: "#facc15", tint: "rgba(250,204,21,0.12)",
      summary: "Train with intent, not ego. Technique-first volume and structured work." };
  return { id: "restore", label: "ACTIVE RESTORATION DAY", color: "#fb5a6e", tint: "rgba(251,90,110,0.12)",
    summary: "Your system is asking for parasympathetic time. Recover hard today." };
}

/* ---------- 5. Directions ----------
   Each direction: what to do, and the number that triggered it. */
const LEVEL_ORDER = { stop: 0, adjust: 1, go: 2 };

/* Every trigger in one place, so tuning after real use is a one-line change.
   The weekly review counts how often each direction fired to show which ones need it. */
export const THRESHOLDS = {
  hrvStopZ: -1.5, // HRV this many SD under normal → no intensity
  hrvAdjustZ: -1, // → cap at RPE 7
  rhrStopDelta: 5, // bpm over normal → possible illness…
  rhrConfirmDays: 2, // …but only a stop once it's lasted this many mornings
  rhrAdjustDelta: 3, // → hydrate early
  sleepDebtH: 2, // hours owed across 3 nights
  shortSleepH: 6, // last night under this → NSDR
  ankleStop: 4, // ankle/hip stiffness /5 → no football
  ankleAdjust: 3, // → prime before loading
  lowerSore: 4, // lower-body soreness /5 → upper session
  lowEnergy: 2, // mental energy /5 → split deep work
  trendFloor: 65, // 3 falling days ending under this → lighter week
  pushScore: 80, // green light needs this score…
  pushHrvZ: 0.5, // …and HRV this many SD above normal
};

export const DIRECTIVE_NAMES = {
  "hrv-low": "No high intensity (low HRV)",
  "hrv-dip": "Cap at RPE 7 (HRV dip)",
  "rhr-high": "Resting HR elevated",
  "rhr-up": "Hydrate early (RHR up)",
  "sleep-debt": "Lights out by 22:00 (sleep debt)",
  "short-sleep": "20-min NSDR (short night)",
  "ankle-flare": "No football (ankle flare)",
  "ankle-prime": "Prime the ankle",
  "lower-sore": "Upper body only",
  "low-energy": "Split deep work",
  "trend-down": "Plan a lighter week",
  push: "Green light: push",
  "on-track": "Stay the course",
  override: "Recover (ill / high stress)",
  "hrv-trend": "7-day HRV below range",
  spacing: "Football tomorrow: legs light",
};

export function generateDirectives({ c, result, baselines, history, today, archetypeId }) {
  const T = THRESHOLDS;
  const d = [];
  const hrvBase = Math.round(baselines.hrv.mean);
  const rhrBase = Math.round(baselines.rhr.mean);
  const debt = sleepDebt(c.sleepHours, baselines.recentSleep);

  // Autonomic
  if (result.hrvZ <= T.hrvStopZ) {
    d.push({ id: "hrv-low", level: "stop", title: "No high-intensity work today",
      why: `HRV ${c.hrv} ms vs your ${hrvBase} ms normal (${result.hrvZ} SD).`,
      action: "Swap training for a 30-min Zone 2 walk and mobility." });
  } else if (result.hrvZ <= T.hrvAdjustZ) {
    d.push({ id: "hrv-dip", level: "adjust", title: "Cap intensity at RPE 7",
      why: `HRV ${c.hrv} ms is ${100 - result.hrvPct}% under your ${hrvBase} ms normal.`,
      action: "Keep the session, drop the top sets, stop 3 reps short of failure." });
  }
  if (result.rhrDelta >= T.rhrStopDelta) {
    // One raised morning is often dehydration or a late meal; two in a row is the illness signal
    const run = rhrRun(history.filter((h) => h.date < today), today, baselines.rhr.mean, T.rhrStopDelta, c.rhr);
    if (run >= T.rhrConfirmDays) {
      d.push({ id: "rhr-high", level: "stop", title: "Resting heart rate is elevated",
        why: `${c.rhr} bpm, ${result.rhrDelta} above your ${rhrBase} bpm normal, ${run} mornings running.`,
        action: "Possible illness or dehydration. 750 ml water before noon, skip football, re-check tomorrow." });
    } else {
      d.push({ id: "rhr-high", level: "adjust", title: "Resting HR up: re-check tomorrow",
        why: `${c.rhr} bpm, ${result.rhrDelta} above your ${rhrBase} bpm normal (first morning).`,
        action: "750 ml water before noon and keep intensity moderate. Two mornings like this means rest." });
    }
  } else if (result.rhrDelta >= T.rhrAdjustDelta) {
    d.push({ id: "rhr-up", level: "adjust", title: "Hydrate early",
      why: `Resting HR ${c.rhr} bpm, ${result.rhrDelta} above normal.`,
      action: "500 ml water with electrolytes before 10:00. No caffeine after 13:00." });
  }

  // Sleep
  if (debt >= T.sleepDebtH) {
    d.push({ id: "sleep-debt", level: "adjust", title: "Lights out by 22:00 tonight",
      why: `${debt} h sleep debt across the last 3 nights.`,
      action: "Wind-down moved 30 min earlier. Bedroom cool and dark." });
  }
  if (c.sleepHours < T.shortSleepH) {
    d.push({ id: "short-sleep", level: "adjust", title: "Add a 20-min NSDR after lunch",
      why: `Only ${c.sleepHours} h sleep last night.`,
      action: "Lie down, eyes closed, guided NSDR. Not a nap longer than 25 min." });
  }

  // Ankle / kinetic chain
  if (c.ankleHip >= T.ankleStop) {
    d.push({ id: "ankle-flare", level: "stop", title: "No football, jumping or cutting",
      why: `Ankle/hip stiffness ${c.ankleHip}/5.`,
      action: "Knee-to-Wall Pulses and Ankle CARs every 3–4 hours today." });
  } else if (c.ankleHip >= T.ankleAdjust) {
    d.push({ id: "ankle-prime", level: "adjust", title: "Prime the ankle before loading",
      why: `Ankle/hip stiffness ${c.ankleHip}/5.`,
      action: "Knee-to-Wall Pulses + Ankle CARs before any training." });
  }
  if (c.lower >= T.lowerSore) {
    d.push({ id: "lower-sore", level: "adjust", title: "Train upper body today",
      why: `Lower-body soreness ${c.lower}/5.`, action: "Schedule now shows an upper session." });
  }

  // Mind
  if (c.energy <= T.lowEnergy) {
    d.push({ id: "low-energy", level: "adjust", title: "Split your deep work",
      why: `Mental energy ${c.energy}/5.`,
      action: "Two 45-min sprints with a 10-min walk between, instead of one long block." });
  }

  // Trend: 3 days falling
  const recent = history.filter((h) => h.date <= today && Number.isFinite(h.score)).slice(-3);
  if (recent.length === 3 && recent[0].score > recent[1].score && recent[1].score > recent[2].score && recent[2].score < T.trendFloor) {
    d.push({ id: "trend-down", level: "adjust", title: "Plan a lighter week",
      why: `Recovery fell 3 days in a row: ${recent.map((r) => r.score).join(" → ")}%.`,
      action: "Drop one training session this week or make it a deload." });
  }

  // Green lights
  if (result.score >= T.pushScore && result.hrvZ >= T.pushHrvZ && !d.some((x) => x.level === "stop")) {
    d.push({ id: "push", level: "go", title: "Green light: push today",
      why: `Score ${result.score}% and HRV ${result.hrvZ > 0 ? "+" : ""}${result.hrvZ} SD above normal.`,
      action: "Attempt a top set or go full intensity at football." });
  }
  if (!d.some((x) => x.level !== "go")) {
    const byDay = {
      high: "Hit the heavy session and protect your 09:00 deep-work block.",
      balanced: "Technique-focused training and steady work. Nothing to fix.",
      restore: "Follow the restoration plan. Recovery is the training today.",
    };
    d.push({ id: "on-track", level: "go", title: "Stay the course",
      why: "No warning signs in sleep, HRV, resting HR or soreness.", action: byDay[archetypeId] });
  }

  return d.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
}

/* ---------- 6. Schedule ---------- */
const PLANS = {
  high: [
    ["07:00", 15, "sun", "Morning sun & 500 ml water", "10 min outside before screens. Add electrolytes."],
    ["07:30", 10, "mobility", "Dynamic warm-up + ankle primer", "Knee-to-Wall Pulses, Ankle CARs, World's Greatest Stretch."],
    ["09:00", 120, "focus", "Deep focus engineering block", "Phone in another room. One problem, two hours."],
    ["11:15", 60, "work", "CRM analysis & reporting", "Batch Slack and email at the end of the block."],
    ["12:30", 40, "fuel", "Lunch + 10-min walk", "40 g protein. Walk to bank daylight."],
    ["14:00", 10, "breath", "Box breathing 4-4-4-4", "Reset before the afternoon push."],
    ["14:15", 120, "work", "Structured work & meetings", "Hardest stakeholder tasks first."],
    ["17:00", 75, "training", "Heavy lift or football session", "Top sets at RPE 8–9. Full ankle warm-up before any football."],
    ["19:00", 45, "fuel", "Recovery dinner", "Carbs + protein within 2 h of training."],
    ["21:30", 45, "wind", "Wind-down & screens off", "Dim lights, 10-min reading, 18 °C bedroom."],
  ],
  balanced: [
    ["07:00", 15, "sun", "Morning sun & hydration", "Light exposure anchors tonight's sleep."],
    ["07:30", 15, "mobility", "Ankle & hip mobility drills", "Full drill list in the mobility panel."],
    ["09:00", 180, "work", "Structured work & meetings", "CRM pipeline review, then meetings."],
    ["12:30", 30, "fuel", "Lunch + short walk", "Easy pace. Keep steps flowing."],
    ["14:00", 15, "breath", "Breathwork & meditation", "Physiological sighs, then 10 min guided."],
    ["14:30", 90, "study", "Deep study block", "One 90-min sprint. Stop while it's going well."],
    ["17:30", 60, "training", "Hypertrophy session (technique focus)", "Moderate load, 2–3 reps in reserve, controlled tempo."],
    ["19:00", 45, "fuel", "Dinner & meal prep for tomorrow", "Prep tomorrow's lunch now."],
    ["21:30", 45, "wind", "Wind-down routine", "No screens after 22:00. Lights out 22:30."],
  ],
  restore: [
    ["08:00", 20, "sun", "Gentle walk & hydration", "Nasal breathing only. Zone 1 pace."],
    ["09:00", 20, "breath", "Deep meditation & breathwork", "NSDR or 4-7-8 breathing. Lie down."],
    ["10:30", 90, "study", "Passive study / reading", "Lectures, docs, or a book. No hard problem solving."],
    ["12:30", 40, "fuel", "Nutrient-dense lunch", "Extra protein and colourful veg for repair."],
    ["14:00", 90, "errands", "Grocery shopping & meal prep", "Light movement that counts. Prep 3 meals."],
    ["16:30", 30, "mobility", "Full mobility & foam rolling", "Calves, quads, adductors, T-spine. Slow tempo."],
    ["18:30", 45, "fuel", "Early dinner", "Finish eating 3 h before bed."],
    ["21:00", 60, "wind", "Extended wind-down", "Warm shower, journal, lights out by 22:00."],
  ],
};

const minusMinutes = (hhmm, m) => {
  const [h, mm] = hhmm.split(":").map(Number);
  const t = h * 60 + mm - m;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

export function generateSchedule(archetypeId, c, directives = []) {
  const has = (id) => directives.some((d) => d.id === id);
  const stop = (id) => directives.some((d) => d.id === id && d.level === "stop");
  return PLANS[archetypeId].map(([time, dur, type, title, detail], i) => {
    const item = { id: `${archetypeId}-${i}`, time, dur, type, title, detail, ...(type === "training" ? { slot: "training" } : {}) };

    if (type === "training" && archetypeId !== "restore") {
      if (stop("hrv-low") || stop("rhr-high")) {
        return { ...item, type: "mobility", title: "Zone 2 walk + mobility (training swapped)",
          detail: "Autonomic markers are low. 30-min easy walk, then the mobility panel." };
      }
      if (has("ankle-flare")) {
        return { ...item, title: archetypeId === "high" ? "Heavy upper lift (football on hold)" : item.title,
          detail: "Ankle/hip stiffness is 4+. No cutting, sprinting or jumping." };
      }
      if (has("lower-sore")) {
        return { ...item, title: "Upper-body session (technique focus)", detail: "Lower body is sore. Keep 2 reps in reserve." };
      }
      if (has("hrv-dip")) return { ...item, detail: `${detail} Cap at RPE 7 today.` };
    }
    if ((type === "focus" || type === "study") && has("low-energy")) {
      return { ...item, detail: "Split into 2 × 45-min sprints with a 10-min walk between." };
    }
    if (type === "wind" && has("sleep-debt")) {
      return { ...item, time: minusMinutes(time, 30), title: `${title} (30 min earlier)`, detail: "Paying down sleep debt. Lights out by 22:00." };
    }
    return item;
  });
}

/* ---------- 7. Mobility ---------- */
const DRILLS = [
  { id: "k2w", name: "Knee-to-Wall Dynamic Pulses", area: "ankle", required: true,
    dose: "10–12 reps / side", cue: "Foot 5–8 cm from wall. Heel stays down." },
  { id: "cars", name: "Ankle CARs", area: "ankle", dose: "5 reps each direction", cue: "Slow 360° circles at your end range." },
  { id: "9090", name: "90/90 Hip Switches", area: "hip", required: true,
    dose: "8–10 reps / side", cue: "Switch knees without using your hands." },
  { id: "cossack", name: "Cossack Squats", area: "hip", required: true,
    dose: "6–8 reps / side", cue: "Sit deep into one side, opposite leg long." },
  { id: "wgs", name: "World's Greatest Stretch", area: "hip", required: true,
    dose: "5 reps / side", cue: "Lunge, elbow to ankle, rotate to ceiling." },
  { id: "drop", name: "Drop Squats", area: "chain", minDay: "balanced", dose: "3 × 8", cue: "Drop fast through the hips. Stick the landing." },
  { id: "slrdl", name: "Single-Leg RDL", area: "chain", minDay: "balanced", dose: "3 × 8–10 / side", cue: "Hips level. Ankle grips the floor." },
  { id: "carry", name: "Suitcase Carry", area: "chain", minDay: "high", dose: "3 × 20–30 m / side", cue: "Heavy bell. Torso stays vertical." },
];
const DAY_RANK = { restore: 0, balanced: 1, high: 2 };

export function buildMobility(c, archetypeId) {
  const areaLoad = { ankle: c.ankleHip, hip: Math.max(c.ankleHip, c.lower), chain: c.lower };
  return DRILLS
    .filter((d) => d.required || d.area !== "chain" || DAY_RANK[archetypeId] >= DAY_RANK[d.minDay])
    .map((d) => {
      const load = areaLoad[d.area];
      return { ...d, load, priority: load >= 4 ? "High" : load >= 3 ? "Medium" : "Maintain" };
    })
    .sort((a, b) => b.load - a.load || Number(!!b.required) - Number(!!a.required));
}

/* ---------- 8. One call for the whole day ----------
   Only checkin/history/today are required. `profile` (wake times, weekly plan) turns on the morning brief,
   the planned-session decision and everything learned. Every input is either strap data or a quick rating. */
const TODAY_FIELDS = ["hrv", "rhr", "sleepHours", "hrvCount", "hrvWindow", "bedTime", "wakeTime", "override", "spo2", "spo2Min", "stages",
  "busy", "footballAt", "busyTomorrow"];

/* `weather` is today's London forecast ({maxTempC, rainMm, windKmh, sunset}) or null; the calendar
   arrives on the checkin as busy/footballAt/busyTomorrow from the Shortcut (times only). */
export function planDay({ checkin, history, today, profile = null, weather = null }) {
  const learned = profile?.learned || {};
  const sleepNeedH = isNum(learned.sleepNeedH) ? learned.sleepNeedH : SLEEP_TARGET_H;
  const override = checkin.override || null;

  const baselines = computeBaselines(history, today, checkin);
  const result = calculateRecovery(checkin, baselines, { today, sleepNeedH });
  const archetype = override ? getArchetype(0) : getArchetype(result.score);
  const todayFields = Object.fromEntries(TODAY_FIELDS.filter((k) => checkin[k] != null).map((k) => [k, checkin[k]]));
  const withToday = upsertDay(history, { ...todayFields, date: today, score: result.score });

  // ---- Directions
  let directives = generateDirectives({ c: checkin, result, baselines, history: withToday, today, archetypeId: archetype.id });
  const trend = hrvTrend(withToday, today);
  if (trend.band === "in" || trend.band === "above") {
    // One low morning inside a normal 7-day trend is mostly noise (HRV4Training's lesson)
    directives = directives.map((d) => (d.id === "hrv-low" ? { ...d, level: "adjust", title: "Low HRV this morning: cap at RPE 8",
      why: `${d.why} Your 7-day average ${trend.avg7} ms is still within your ${trend.low}–${trend.high} ms range.`,
      action: "Train, but no max efforts or top sets today." } : d));
  }
  if (trend.band === "below") {
    directives.push({ id: "hrv-trend", level: "adjust", title: "7-day HRV below your normal range",
      why: `7-day average ${trend.avg7} ms vs your ${trend.low}–${trend.high} ms range.`,
      action: "Cut training volume by 30–40 % and keep RPE ≤ 7 until it's back in range." });
  }

  const planned = plannedSession(profile, today);
  const tomorrowPlanned = plannedSession(profile, shiftKey(today, 1));
  if (planned === "lower" && tomorrowPlanned === "football") {
    directives.push({ id: "spacing", level: "adjust", title: "Football tomorrow: keep legs light",
      why: `Heavy legs today leave about 24 h before football (aim for ${LOAD.lowerBeforeFootballH} h).`,
      action: "Swap to upper body, or halve lower-body volume." });
  } else if (isStrengthDay(planned) && tomorrowPlanned === "football") {
    directives.push({ id: "spacing", level: "adjust", title: "Football tomorrow: keep legs light",
      why: `Leg work today leaves about 24 h before football (aim for ${LOAD.lowerBeforeFootballH} h).`,
      action: "Today's session already drops the Nordic and one round of leg work." });
  }
  if (override) {
    directives = directives.filter((d) => d.id !== "push");
    directives.unshift({ id: "override", level: "stop",
      title: { ill: "Recover: you're unwell", stress: "Recover: high-stress day" }[override] ?? "Recover: rest day",
      why: `You marked today as ${OVERRIDE_LABELS[override] || override}. It's left out of your baselines.`,
      action: "Walk, mobility, breathwork and an early night. No training." });
  }
  // Overnight oxygen only ever supports the resting-HR warning; it never fires a direction of its own
  const spo2 = spo2Status(checkin, history, today);
  if (spo2?.down && !spo2.artefact) {
    directives = directives.map((d) => (d.id === "rhr-high" ? { ...d,
      why: `${d.why} Overnight oxygen is down ${spo2.drop} points too (${spo2.value} % vs your ${spo2.baseline} %).` } : d));
  }
  if (directives.some((d) => d.level !== "go")) directives = directives.filter((d) => d.id !== "on-track");
  directives.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);

  // ---- Training decision
  const rhrDays = baselines.source === "rolling" ? rhrRun(history.filter((h) => h.date < today), today, baselines.rhr.mean, THRESHOLDS.rhrStopDelta, checkin.rhr) : 0;
  const decision = planned ? trainingDecision({ trend, result, planned, ankleHip: checkin.ankleHip, rhrDays, override,
    sleepHours: checkin.sleepHours, ankleStop: THRESHOLDS.ankleStop, hrvStopZ: THRESHOLDS.hrvStopZ,
    hrvAdjustZ: THRESHOLDS.hrvAdjustZ, pushScore: THRESHOLDS.pushScore }) : null;

  // ---- Schedule
  const activity = activityVitals(history, today);
  let schedule = addEasyWalk(applyDecision(generateSchedule(archetype.id, checkin, directives), decision, planned), archetype.id, activity);
  if (isWeekend(today) && isNum(learned.chronotypeMin)) {
    const shift = chronotypeShiftMin(learned.chronotypeMin);
    if (shift) schedule = schedule.map((i) => (i.type === "wind" ? i : { ...i, time: fromMin(toMin(i.time) + shift) }));
  }

  // ---- Today's strength session (M8.1): the engine set how hard; this picks what
  const session = isStrengthDay(planned)
    ? buildSession({ dayType: planned, archetypeId: archetype.id, decision, directives, profile, history, checkin, today })
    : null;
  if (session && !session.recovery) {
    schedule = schedule.map((i) => (i.slot !== "training" ? i : { ...i, type: "training", dur: session.minutes,
      title: `${session.label} · ${session.minutes} min${{ cap: " - cap at RPE 8", push: " - push", reduce: " - reduced" }[decision?.decision] ?? ""}`,
      detail: `${session.skill ? `Handstand skill ${session.skill.minutes} min first. ` : ""}${session.blocks.map((b) => b.pair.map((p) => p.name).join(" + ")).join(" · ")}. ${decision?.detail ?? ""}`.trim() }));
  }

  // ---- Tonight and tomorrow morning (M10): wake first (tomorrow's calendar can pull it earlier),
  // then the bedtime from that wake, so the two always agree. The provisional bedtime from the
  // usual wake is what wakeTomorrow protects the sleep need against.
  const debt = sleepDebt(checkin.sleepHours, baselines.recentSleep, sleepNeedH);
  const tomorrow = shiftKey(today, 1);
  let bed = null, wake = null, coffee = null, dinner = null, avgBed7 = null;
  if (profile) {
    avgBed7 = avgBedtime7(withToday, today);
    const hardTomorrow = isHardSession(tomorrowPlanned);
    const bed0 = targetBedtime({ wakeTomorrow: wakeFor(profile, tomorrow), sleepNeedH, debtH: debt, hardTomorrow, avgBed7 });
    const wakeKnown = isHHMM(profile.usualWake) || (profile.wakeByDay && Object.values(profile.wakeByDay).some(isHHMM));
    const weekdayWake = ["mon", "tue", "wed", "thu", "fri"].map((d) => profile.wakeByDay?.[d]).find(isHHMM) ?? profile.usualWake;
    wake = wakeTomorrow({ busyTomorrow: checkin.busyTomorrow ?? null, sleepNeedH, chronotype: learned.chronotypeMin ?? null,
      debtH: debt, usualWake: wakeKnown ? wakeFor(profile, tomorrow) : null, weekdayWake,
      bedtime: bed0.time, tomorrow, sleepNeedLearned: isNum(learned.sleepNeedH) });
    bed = wake.status === "ready"
      ? targetBedtime({ wakeTomorrow: wake.time, sleepNeedH, debtH: debt, hardTomorrow, avgBed7 })
      : bed0;
    coffee = coffeeCutoff({ bedtime: bed.time, debtH: debt, trend });
    dinner = dinnerFinish({ bedtime: bed.time, footballAt: checkin.footballAt || null });
  }

  // ---- The five daily directives (M10). Computed before the calendar fit so an endurance or
  // mobility answer can shape the training slot the calendar then moves around busy time.
  const footballStop = directives.find((d) => d.level === "stop" && ["ankle-flare", "hrv-low", "rhr-high", "override"].includes(d.id));
  const footballBlocked = !!footballStop || decision?.decision === "recover";
  const daily = dailyDirectives({ archetypeId: archetype.id, score: result.score, decision, directives, planned,
    checkin, history, today, profile, learned, trend, debtH: debt, sleepNeedH,
    sleepNeedLearned: isNum(learned.sleepNeedH), bedtime: wake?.status === "ready" ? bed : null, wake,
    footballAt: checkin.footballAt || null, footballBlocked, session });
  if (daily.train.type === "endurance" && planned !== "zone2" && !checkin.footballAt) {
    schedule = schedule.map((i) => (i.slot !== "training" ? i : { ...i, type: "training", dur: 30,
      title: "Zone 2 · 20–40 min (low ankle impact)", detail: daily.train.reason }));
  }
  if (daily.train.type === "mobility" && daily.handstand.block.included) {
    let noted = false;
    schedule = schedule.map((i) => {
      if (noted || i.type !== "mobility") return i;
      noted = true;
      return { ...i, detail: `Start with the handstand skill block: ${daily.handstand.block.exercise.name}, ${daily.handstand.block.exercise.dose}. ${i.detail}` };
    });
  }

  // ---- Fit the plan around today's real calendar (M9). A fixture in the calendar replaces the
  // training slot unless a stop direction or a recover decision rules football out.
  const calendar = fitScheduleToCalendar(schedule, {
    busy: checkin.busy || [],
    footballAt: checkin.footballAt || null,
    footballBlocked,
    footballBlockReason: footballStop ? footballStop.title : decision?.decision === "recover" ? "Recovery decision: no football today." : null,
  });
  schedule = calendar.schedule;

  // ---- Morning brief (needs a profile)
  let brief = null;
  if (profile) {
    const cutoffs = { ...eveningCutoffs(bed.time), coffee: coffee.time, lastMeal: dinner.standardTime };
    brief = {
      planned, tomorrowPlanned, decision, bedtime: bed, cutoffs, sleepNeedH,
      wakeTomorrow: wake, coffee, dinner,
      sleepNeedLearned: isNum(learned.sleepNeedH),
      focus: dailyFocus({ result, debt, trend, checkin, bedtime: bed.time, avgBed7, lastBed: checkin.bedTime }),
      fact: factOfTheDay(factContext({ checkin, result, debt, trend, planned, today,
        irregular: !!(avgBed7 && checkin.bedTime && Math.abs(toMin(checkin.bedTime) - toMin(avgBed7)) >= 45) }), today),
    };
    schedule = applyBriefToSchedule(schedule, brief);
  }

  return {
    baselines, result, archetype, directives, schedule,
    drills: [...buildMobility(checkin, archetype.id), ...mobilityExtras({ history: history.filter((h) => h.date < today), flare: directives.some((d) => d.id === "ankle-flare"),
      strengthDay: !!session && !session.recovery, equipment: profile?.equipment }).map((ex) => ({
      id: ex.id, name: ex.name, area: ex.pattern === "calf" ? "ankle" : "balance", dose: formatDose(ex), required: false,
      cue: ex.pattern === "calf" ? "Full range, slow down. Strength days only." : "Ankle rehab: most days for at least 6 weeks after the sprain.",
      load: checkin.ankleHip, priority: checkin.ankleHip >= 4 ? "High" : checkin.ankleHip >= 3 ? "Medium" : "Maintain" }))],
    session,
    sleepDebt: debt,
    confidence: dataConfidence({ ...checkin, override }),
    baselineNights: baselineNights(withToday, today),
    trend, planned, decision, brief, daily,
    calendar: { busyMinutes: calendar.busyMinutes, moved: calendar.moved, shortened: calendar.shortened,
      dropped: calendar.dropped, football: calendar.football },
    weather: weather ? { summary: weatherSummary(weather), notes: weatherNotes(weather, { archetypeId: archetype.id }) } : null,
    freshness: dataFreshness(history, today),
    load: hrLoadSummary(history, today),
    maxHr: personalMaxHr(history, profile, today),
    activity, spo2,
    stages: sleepStages(checkin.stages),
  };
}

/* ---------- 9. Weekly review ----------
   Last 7 days (today included) against the 7 before. HRV and RHR are compared with
   the 30-day baseline as it stood when the week started, so a bad week can't hide
   by dragging its own baseline down. Each focus item states the number behind it. */
export const REVIEW_MIN_CHECKINS = 3;
export const MOBILITY_DAY_MIN_DRILLS = 4; // the four drills that are always on the list

const avgOf = (rows, key, digits = 1) => {
  const xs = rows.map((r) => r[key]).filter(Number.isFinite);
  if (!xs.length) return null;
  const f = 10 ** digits;
  return Math.round(mean(xs) * f) / f;
};

export function weeklyReview(history, today) {
  const from = shiftKey(today, -6);
  const prevFrom = shiftKey(today, -13);
  const inWeek = history.filter((h) => h.date >= from && h.date <= today);
  const inPrev = history.filter((h) => h.date >= prevFrom && h.date < from);
  const week = inWeek.filter((h) => Number.isFinite(h.score));
  const prev = inPrev.filter((h) => Number.isFinite(h.score));

  // Score and day mix
  const avg = avgOf(week, "score", 0);
  const prevAvg = avgOf(prev, "score", 0);
  const byScore = [...week].sort((a, b) => b.score - a.score);
  const days = { high: 0, balanced: 0, restore: 0 };
  week.forEach((h) => { days[getArchetype(h.score).id] += 1; });

  // Autonomic vs the baseline at the start of the week
  const b = computeBaselines(history, from, {});
  const rolling = b.source === "rolling";
  const hrvAvg = avgOf(inWeek, "hrv", 0);
  const rhrAvg = avgOf(inWeek, "rhr", 0);
  const hrv = { avg: hrvAvg, baseline: rolling ? Math.round(b.hrv.mean) : null,
    pct: rolling && hrvAvg != null ? Math.round((hrvAvg / b.hrv.mean) * 100) : null };
  const rhr = { avg: rhrAvg, baseline: rolling ? Math.round(b.rhr.mean) : null,
    delta: rolling && rhrAvg != null ? Math.round(rhrAvg - b.rhr.mean) : null };

  // Sleep
  const nights = inWeek.map((h) => h.sleepHours).filter(Number.isFinite);
  const sleep = { avg: avgOf(inWeek, "sleepHours"), nights: nights.length,
    under7: nights.filter((h) => h < 7).length,
    debt: round1(nights.reduce((s, h) => s + Math.max(0, SLEEP_TARGET_H - h), 0)) };

  // Ankle rehab
  const ankleAvg = avgOf(week, "ankleHip");
  const anklePrev = avgOf(prev, "ankleHip");
  const ankle = { avg: ankleAvg, prevAvg: anklePrev,
    delta: ankleAvg != null && anklePrev != null ? round1(ankleAvg - anklePrev) : null };

  // Adherence (only days where the plan was tracked)
  const tracked = week.filter((h) => Number.isFinite(h.blocksTotal) && h.blocksTotal > 0);
  const blocksDone = tracked.reduce((s, h) => s + (h.blocksDone || 0), 0);
  const blocksTotal = tracked.reduce((s, h) => s + h.blocksTotal, 0);
  const adherence = { days: tracked.length,
    planPct: blocksTotal ? Math.round((blocksDone / blocksTotal) * 100) : null,
    mobilityDays: tracked.filter((h) => (h.drillsDone || 0) >= MOBILITY_DAY_MIN_DRILLS).length };

  // How often each direction fired - the evidence for tuning THRESHOLDS
  const counts = {};
  week.forEach((h) => (h.directives || []).forEach((id) => { counts[id] = (counts[id] || 0) + 1; }));
  const fired = Object.entries(counts)
    .map(([id, count]) => ({ id, count, name: DIRECTIVE_NAMES[id] || id }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));

  const review = {
    from, to: today, checkins: week.length,
    needed: Math.max(0, REVIEW_MIN_CHECKINS - week.length),
    score: { avg, prevAvg, delta: avg != null && prevAvg != null ? avg - prevAvg : null,
      best: byScore[0] || null, worst: byScore.length > 1 ? byScore[byScore.length - 1] : null },
    days, hrv, rhr, sleep, ankle, adherence, fired,
  };
  review.focus = review.needed ? [] : weeklyFocus(review);
  return review;
}

function weeklyFocus({ score, days, hrv, rhr, sleep, ankle, adherence, checkins }) {
  const f = [];
  if (hrv.pct != null && hrv.pct <= 95) {
    f.push({ id: "w-hrv", level: hrv.pct <= 90 ? "stop" : "adjust", title: "Make next week a deload",
      why: `HRV averaged ${hrv.avg} ms, ${100 - hrv.pct}% under your ${hrv.baseline} ms normal.`,
      action: "Cut working sets by a third and keep RPE ≤ 7 until HRV is back within 5%." });
  }
  if (rhr.delta != null && rhr.delta >= THRESHOLDS.rhrAdjustDelta) {
    f.push({ id: "w-rhr", level: "adjust", title: "Resting HR is running high",
      why: `Averaged ${rhr.avg} bpm, ${rhr.delta} above your ${rhr.baseline} bpm normal.`,
      action: "500 ml water before 10:00 daily, caffeine cut-off 13:00. Watch for illness." });
  }
  if (sleep.avg != null && sleep.avg < 7) {
    f.push({ id: "w-sleep", level: "adjust", title: "Protect your sleep window",
      why: `Averaged ${sleep.avg} h; ${sleep.under7} of ${sleep.nights} nights under 7 h (${sleep.debt} h owed).`,
      action: "Lights out by 22:30 on at least 5 nights." });
  }
  if (days.restore >= 3) {
    f.push({ id: "w-restore", level: "adjust", title: "Plan a lighter week",
      why: `${days.restore} Active Restoration days out of ${checkins}.`,
      action: "Drop one training session or swap a football session for Zone 2." });
  }
  if (ankle.avg != null && ankle.avg >= 3) {
    f.push({ id: "w-ankle", level: "adjust", title: "Ankle work every day",
      why: `Ankle/hip stiffness averaged ${ankle.avg}/5${ankle.delta != null ? ` (${ankle.delta > 0 ? "+" : ""}${ankle.delta} vs last week)` : ""}.`,
      action: "Knee-to-Wall Pulses + Ankle CARs every morning and before any training." });
  } else if (ankle.delta != null && ankle.delta <= -0.5) {
    f.push({ id: "w-ankle-up", level: "go", title: "Ankle is improving",
      why: `Stiffness down from ${ankle.prevAvg} to ${ankle.avg}/5.`,
      action: "Keep the drills and add Single-Leg RDL 3 × 8 to build stability." });
  }
  if (adherence.days >= REVIEW_MIN_CHECKINS && adherence.mobilityDays < 5) {
    f.push({ id: "w-mobility", level: "adjust", title: "Hit mobility on 5+ days",
      why: `Full ankle–hip routine on ${adherence.mobilityDays} of ${adherence.days} tracked days.`,
      action: "Do the four core drills straight after the morning check-in." });
  }
  if (days.high >= 4 && (hrv.pct == null || hrv.pct >= 100) && !f.some((x) => x.level === "stop")) {
    f.push({ id: "w-progress", level: "go", title: "Room to progress",
      why: `${days.high} High Output days${hrv.pct != null ? ` and HRV at ${hrv.pct}% of normal` : ""}.`,
      action: "Add 2.5 kg to your main lifts or one extra working set." });
  }
  if (!f.some((x) => x.level !== "go")) {
    f.push({ id: "w-steady", level: "go", title: "Repeat this week",
      why: `Averaged ${score.avg}% with no red flags in sleep, HRV, resting HR or ankle.`,
      action: "Same structure next week." });
  }
  return f.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
}

/* ---------- 10. Cloud sync (Supabase) ----------
   The phone stays the source of truth offline; the cloud is a copy that lets other devices catch up.
   Each day carries `updatedAt` (ms) from the device that last changed it, so the newest write wins.
   Days without a stamp (backfill, data from before sync) count as oldest, and a real check-in
   beats a backfilled day on a tie. Pure functions: the UI only moves rows in and out. */
const stampOf = (d) => (Number.isFinite(d?.updatedAt) ? d.updatedAt : 0);
const hasScore = (d) => Number.isFinite(d?.score);

export function mergeHistories(local, remote) {
  const byDate = new Map(remote.map((d) => [d.date, d]));
  for (const l of local) {
    const r = byDate.get(l.date);
    if (!r) { byDate.set(l.date, l); continue; }
    const localWins = stampOf(l) !== stampOf(r) ? stampOf(l) > stampOf(r) : hasScore(l) || !hasScore(r);
    // Fields only one side has survive; the winner's fields overwrite the rest
    byDate.set(l.date, localWins ? { ...r, ...l } : { ...l, ...r });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/* Days in `history` that differ from the last copy the cloud confirmed (a Map of date → JSON). */
export function changedDays(history, synced) {
  return history.filter((d) => synced.get(d.date) !== JSON.stringify(d));
}

/* The ratings from the newest scored day, so a second device shows the same check-in.
   Estimated backfill scores carry no ratings, so they never count as the ratings source. */
const RATING_KEYS = ["sleepHours", "sleepQuality", "hrv", "rhr", "upper", "lower", "ankleHip", "energy"];
export function latestRatings(history) {
  const last = [...history].reverse().find((d) => hasScore(d) && !d.scoreEstimated);
  if (!last) return null;
  return Object.fromEntries(RATING_KEYS.filter((k) => Number.isFinite(last[k])).map((k) => [k, last[k]]));
}
