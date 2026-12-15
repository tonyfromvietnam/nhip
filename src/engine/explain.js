/* =========================================================================
   M13 - Metric explainers and the focus window. Pure, read-only: nothing here
   changes scores, weights or decision records.

   Each core metric is shown three ways: today, against the same day last
   week, and against the owner's own previous-30-day average. One plain
   Vietnamese line per metric says what it is and what today's value suggests.
   Missing or sparse data stays "chưa đủ dữ liệu" - never a fabricated delta.

   The focus window is an estimate from sleep timing (chronotype when learned,
   else the median wake time), labelled with its basis. Once the owner logs
   focusAm / focusPm ratings (1-5, sent by the morning Shortcut for
   yesterday), 10 paired days replace the estimate with his own averages.
   ========================================================================= */
import { isNum, mean, median, round1, shiftKey, toMin, fromMin, isHHMM, eveningMin, clamp } from "./util.js";

export const EXPLAIN = {
  minDays30: 5, // previous days needed before a 30-day average is shown
  focusMinWakeDays: 7, // wake times needed for the sleep-based estimate
  focusMinRatedDays: 10, // paired focusAm/focusPm days before ratings win
};

const fmtVi = (v, decimals) => {
  if (!isNum(v)) return null;
  const s = decimals > 0 ? v.toFixed(decimals) : String(Math.round(v));
  return s.replace(".", ",");
};

/* Verdict bands vs the 30-day average. `good` / `watch` are the signed deltas
   (today minus average) at which the reading counts as clearly better/worse
   than the owner's own normal; between them is "quanh mức thường". */
const METRICS = [
  {
    key: "score", label: "Điểm hồi phục", unit: "", decimals: 0, higherBetter: true,
    good: 5, watch: -5,
    what: "Điểm tổng hợp từ giấc ngủ, HRV, nhịp tim nghỉ, đau mỏi và năng lượng. Cao là cơ thể sẵn sàng hơn.",
    today: {
      good: "Hôm nay trên mức thường của cậu: tập theo kế hoạch được, vẫn giữ bài cổ chân trong giới hạn phục hồi.",
      neutral: "Hôm nay quanh mức thường của cậu: tập vừa phải, nghe cơ thể trong buổi tập.",
      watch: "Hôm nay dưới mức thường của cậu: giảm tải, ưu tiên ngủ sớm tối nay.",
    },
  },
  {
    key: "hrv", label: "HRV", unit: "ms", decimals: 0, higherBetter: true,
    goodPct: 5, watchPct: -5,
    what: "Độ biến thiên nhịp tim lúc ngủ: khoảng cách giữa các nhịp tim thay đổi bao nhiêu. So với mức thường của chính cậu, cao thường là hồi phục tốt, thấp là cơ thể còn mệt hoặc căng.",
    today: {
      good: "HRV hôm nay trên mức thường: hệ thần kinh đã hồi phục tốt.",
      neutral: "HRV hôm nay quanh mức thường: không có tín hiệu bất thường.",
      watch: "HRV hôm nay dưới mức thường: cơ thể còn mệt, tránh tập tối đa hôm nay.",
    },
  },
  {
    key: "rhr", label: "Nhịp tim nghỉ", unit: "bpm", decimals: 0, higherBetter: false,
    good: -2, watch: 3,
    what: "Nhịp tim lúc nghỉ ngơi hoàn toàn. Thấp hơn mức thường của cậu thường là khỏe và hồi phục tốt; cao hơn hẳn có thể do thiếu ngủ, ốm, rượu bia hoặc tập quá sức.",
    today: {
      good: "Nhịp tim nghỉ hôm nay thấp hơn mức thường: dấu hiệu hồi phục tốt.",
      neutral: "Nhịp tim nghỉ hôm nay quanh mức thường.",
      watch: "Nhịp tim nghỉ hôm nay cao hơn mức thường: để ý giấc ngủ và dấu hiệu ốm.",
    },
  },
  {
    key: "sleepHours", label: "Giấc ngủ", unit: "giờ", decimals: 1, higherBetter: true,
    good: 0.3, watch: -0.5,
    what: "Tổng thời gian ngủ thật đêm qua. Đủ giấc là nền của điểm hồi phục; thiếu ngủ vài đêm liên tiếp sẽ kéo HRV xuống.",
    today: {
      good: "Đêm qua ngủ dài hơn mức thường: nền tốt cho hôm nay.",
      neutral: "Đêm qua ngủ quanh mức thường của cậu.",
      watch: "Đêm qua ngủ ngắn hơn mức thường: tối nay đi ngủ sớm hơn để bù.",
    },
  },
  {
    key: "sleepQuality", label: "Chất lượng ngủ", unit: "/10", decimals: 0, higherBetter: true,
    good: 1, watch: -1, rated: "sleepQualityRatedOn",
    what: "Điểm cậu tự chấm sáng dậy: ngủ có sâu và tỉnh táo không. Chỉ tính những ngày cậu chấm thật, không tính điểm mang sang từ hôm trước.",
    today: {
      good: "Sáng nay cậu chấm giấc ngủ tốt hơn mức thường.",
      neutral: "Chất lượng ngủ quanh mức thường của cậu.",
      watch: "Cậu chấm giấc ngủ kém hơn mức thường: xem lại giờ cà phê và giờ đi ngủ.",
    },
  },
  {
    key: "energy", label: "Năng lượng", unit: "/5", decimals: 0, higherBetter: true,
    good: 0.5, watch: -0.5, rated: "ratedOn",
    what: "Mức năng lượng tinh thần cậu tự chấm buổi sáng. Thấp nhiều ngày liên tiếp thường đi cùng thiếu ngủ hoặc căng thẳng kéo dài.",
    today: {
      good: "Năng lượng sáng nay trên mức thường: hợp để xử lý việc khó.",
      neutral: "Năng lượng quanh mức thường của cậu.",
      watch: "Năng lượng dưới mức thường: chia việc khó thành đoạn ngắn, đừng cố một mạch.",
    },
  },
];

const valueOf = (day, def) => {
  if (!day || day.override) return null;
  if (def.rated && day[def.rated] !== day.date && day.ratedOn !== day.date) return null;
  const v = day[def.key];
  return isNum(v) ? v : null;
};

function verdictOf(def, delta, avg30) {
  if (delta == null) return null;
  const good = def.goodPct != null ? (avg30 * def.goodPct) / 100 : def.good;
  const watch = def.watchPct != null ? (avg30 * def.watchPct) / 100 : def.watch;
  if (def.higherBetter) return delta >= good ? "good" : delta <= watch ? "watch" : "neutral";
  return delta <= good ? "good" : delta >= watch ? "watch" : "neutral";
}

/* history: day records. current: today's live values (checkin + score) that
   override today's stored record. Returns one row per metric. */
export function metricExplainers(history, today, current = {}) {
  const byDate = new Map(history.map((h) => [h.date, h]));
  const todayRecord = { ...(byDate.get(today) || {}), date: today, ...current };
  return METRICS.map((def) => {
    const value = valueOf(todayRecord, def);
    const weekAgoDay = byDate.get(shiftKey(today, -7));
    const weekAgo = valueOf(weekAgoDay, def);
    const prior = [];
    for (let i = 1; i <= 30; i++) {
      const v = valueOf(byDate.get(shiftKey(today, -i)), def);
      if (v != null) prior.push(v);
    }
    const avg30 = prior.length >= EXPLAIN.minDays30 ? mean(prior) : null;
    const delta7 = value != null && weekAgo != null ? round1(value - weekAgo) : null;
    const delta30 = value != null && avg30 != null ? round1(value - avg30) : null;
    const verdict = verdictOf(def, delta30, avg30);
    return {
      key: def.key, label: def.label, unit: def.unit, decimals: def.decimals,
      higherBetter: def.higherBetter,
      value, valueText: fmtVi(value, def.decimals),
      weekAgo, delta7, delta7Text: fmtVi(delta7, def.decimals),
      avg30: avg30 != null ? round1(avg30) : null, avg30Text: fmtVi(avg30, def.decimals),
      delta30, delta30Text: fmtVi(delta30, def.decimals),
      days30: prior.length,
      verdict,
      meaning: def.what,
      todayLine: verdict ? def.today[verdict] : null,
      enough: value != null && (delta7 != null || delta30 != null),
    };
  });
}

/* ---------- Focus window: when does he work most effectively? ---------- */

function ratedFocus(history, today) {
  const pairs = history.filter((d) => d.date < today && isNum(d.focusAm) && isNum(d.focusPm));
  if (pairs.length < EXPLAIN.focusMinRatedDays) return { ready: false, n: pairs.length, needed: EXPLAIN.focusMinRatedDays };
  const am = round1(mean(pairs.map((d) => d.focusAm)));
  const pm = round1(mean(pairs.map((d) => d.focusPm)));
  return { ready: true, n: pairs.length, am, pm, better: am === pm ? "even" : am > pm ? "morning" : "evening" };
}

/* Estimate from sleep timing only. Peak alertness typically sits a few hours
   after waking, with an early-afternoon dip and a smaller evening rebound;
   a later chronotype shifts the whole pattern later. Labelled an estimate. */
export function focusWindow(history, today, { chronotypeMin = null, chronotypeType = null } = {}) {
  const rated = ratedFocus(history, today);
  if (rated.ready) {
    return {
      status: "rated", basis: "ratings", n: rated.n, am: rated.am, pm: rated.pm, better: rated.better,
      line: rated.better === "even"
        ? `Từ ${rated.n} ngày cậu tự chấm, sáng và chiều-tối tập trung ngang nhau (${String(rated.am).replace(".", ",")}/5).`
        : `Từ ${rated.n} ngày cậu tự chấm, cậu tập trung tốt hơn vào ${rated.better === "morning" ? "buổi sáng" : "chiều-tối"} (${String(rated.am).replace(".", ",")}/5 buổi sáng, ${String(rated.pm).replace(".", ",")}/5 chiều-tối).`,
    };
  }

  const wakes = history
    .filter((d) => d.date < today && d.date >= shiftKey(today, -30) && isHHMM(d.wakeTime))
    .map((d) => toMin(d.wakeTime));
  const midpoints = history
    .filter((d) => d.date < today && isHHMM(d.bedTime) && isHHMM(d.wakeTime))
    .map((d) => {
      const bed = eveningMin(d.bedTime), wake = toMin(d.wakeTime) + 1440;
      const dur = wake - bed;
      return dur >= 180 && dur <= 840 ? (bed + dur / 2 - 1440 + 1440) % 1440 : null;
    })
    .filter((v) => v != null);

  if (wakes.length < EXPLAIN.focusMinWakeDays && !isNum(chronotypeMin)) {
    return {
      status: "not-enough", basis: null, n: wakes.length, needed: EXPLAIN.focusMinWakeDays,
      ratedN: rated.n, ratedNeeded: rated.needed,
      line: "Chưa đủ dữ liệu để ước tính khung giờ tập trung. Cần thêm giờ dậy từ đồng bộ buổi sáng, hoặc chấm tập trung sáng và chiều-tối qua Shortcut.",
    };
  }

  const wake = wakes.length ? Math.round(median(wakes)) : null;
  const lateShift = chronotypeType === "later" ? 60 : chronotypeType === "earlier" ? -30
    : isNum(chronotypeMin) ? clamp(Math.round((chronotypeMin - 210) / 30) * 15, -30, 90) : 0;
  const anchor = wake != null ? wake : 7 * 60;
  const peakStart = anchor + 120 + lateShift;
  const peakEnd = anchor + 300 + lateShift;
  const dipStart = anchor + 360 + lateShift;
  const dipEnd = anchor + 480 + lateShift;
  const eveningStart = anchor + 600 + lateShift;
  const eveningEnd = anchor + 780 + lateShift;
  const basisParts = [];
  if (wake != null) basisParts.push(`giờ dậy trung vị ${fromMin(wake)} trong 30 ngày qua (${wakes.length} ngày)`);
  if (isNum(chronotypeMin)) basisParts.push(`điểm giữa giấc ngủ ngày nghỉ ${fromMin(chronotypeMin)}`);
  else if (midpoints.length) basisParts.push(`${midpoints.length} đêm có giờ ngủ và giờ dậy`);
  return {
    status: "estimate", basis: "sleep", n: wakes.length,
    ratedN: rated.n, ratedNeeded: rated.needed,
    peak: { start: fromMin(peakStart), end: fromMin(peakEnd) },
    dip: { start: fromMin(dipStart), end: fromMin(dipEnd) },
    evening: { start: fromMin(eveningStart), end: fromMin(eveningEnd) },
    line: `Ước tính từ ${basisParts.join(" và ")}: cậu tỉnh táo nhất khoảng ${fromMin(peakStart)}-${fromMin(peakEnd)}, dễ chùng xuống ${fromMin(dipStart)}-${fromMin(dipEnd)}, rồi hồi lại buổi tối ${fromMin(eveningStart)}-${fromMin(eveningEnd)}. Đây là ước tính từ giấc ngủ, chưa phải số đo tập trung thật.`,
  };
}
