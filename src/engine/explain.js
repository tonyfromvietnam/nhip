/* =========================================================================
   M13 - Metric explainers and the focus window. Pure, read-only: nothing here
   changes scores, weights or decision records.

   Each core metric is shown three ways: today, against the same day last
   week, and against the owner's own previous-30-day average. One plain
   Vietnamese line per metric says what it is and what today's value suggests.
   Missing or sparse data stays "chưa đủ dữ liệu" - never a fabricated delta.

   The focus window is an inference from sleep timing only (chronotype when
   learned, else the median wake time), labelled with its basis. The owner
   asked for no extra questions, so passiveInsights uses only data already
   collected: sleep, HRV, scores, training, calendar busy blocks, weekends.
   ========================================================================= */
import { isNum, mean, median, round1, shiftKey, toMin, fromMin, isHHMM, eveningMin, clamp, isWeekend } from "./util.js";

export const EXPLAIN = {
  minDays30: 5, // previous days needed before a 30-day average is shown
  focusMinWakeDays: 7, // wake times needed for the sleep-based estimate
  insightMinEach: 4, // days in each group before a comparison is shown
  insightSolidEach: 8, // at or above this per group, not labelled preliminary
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
    glance: {
      good: "Trên mức thường: tập theo kế hoạch, giữ cổ chân trong giới hạn.",
      neutral: "Quanh mức thường: cơ thể ổn, tập vừa sức.",
      watch: "Dưới mức thường: giảm tải, ưu tiên ngủ sớm tối nay.",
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
    glance: {
      good: "Trên mức thường: hồi phục tốt, tập theo kế hoạch được.",
      neutral: "Quanh mức thường: cơ thể ổn, tập vừa sức.",
      watch: "Dưới mức thường: cơ thể còn mệt, tránh tập tối đa hôm nay.",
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
    glance: {
      good: "Thấp hơn mức thường: hồi phục tốt, giữ nhịp sinh hoạt này.",
      neutral: "Quanh mức thường: không có tín hiệu bất thường.",
      watch: "Cao hơn mức thường: cơ thể đang gánh tải, ưu tiên ngủ sớm.",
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
    glance: {
      good: "Ngủ dài hơn mức thường: nền tốt cho hôm nay.",
      neutral: "Ngủ quanh mức thường: giữ giờ ngủ đều như vậy.",
      watch: "Ngủ thiếu so với mức thường: hôm nay dễ mệt, cắt cà phê sớm.",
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
    glance: {
      good: "Ngủ sâu hơn mức thường: sáng nay tỉnh táo hơn.",
      neutral: "Quanh mức thường: giấc ngủ ổn định.",
      watch: "Kém hơn mức thường: xem lại cà phê và giờ đi ngủ.",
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
    glance: {
      good: "Trên mức thường: hợp để xử lý việc khó.",
      neutral: "Quanh mức thường: chia việc theo nhịp đều.",
      watch: "Dưới mức thường: chia việc khó thành đoạn ngắn.",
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
      glance: verdict ? def.glance[verdict] : "Chưa đủ dữ liệu để kết luận.",
      enough: value != null && (delta7 != null || delta30 != null),
    };
  });
}

/* Short glance line per metric for the bento tiles: state vs his own
   30-day normal plus one implication for today, readable in one look.
   Returns a map key -> line. Sparse data stays honest. */
export function glanceLines(history, today, current = {}) {
  return Object.fromEntries(metricExplainers(history, today, current).map((r) => [r.key, r.glance]));
}

/* ---------- Focus window: when does he work most effectively? ---------- */

/* Estimate from sleep timing only. Peak alertness typically sits a few hours
   after waking, with an early-afternoon dip and a smaller evening rebound;
   a later chronotype shifts the whole pattern later. Labelled an estimate. */
export function focusWindow(history, today, { chronotypeMin = null, chronotypeType = null } = {}) {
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
      line: "Chưa đủ dữ liệu để suy ra khung giờ tập trung từ giấc ngủ. App sẽ tự phân tích khi dữ liệu đồng bộ đủ ngày.",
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
    peak: { start: fromMin(peakStart), end: fromMin(peakEnd) },
    dip: { start: fromMin(dipStart), end: fromMin(dipEnd) },
    evening: { start: fromMin(eveningStart), end: fromMin(eveningEnd) },
    line: `Ước tính từ ${basisParts.join(" và ")}: cậu tỉnh táo nhất khoảng ${fromMin(peakStart)}-${fromMin(peakEnd)}, dễ chùng xuống ${fromMin(dipStart)}-${fromMin(dipEnd)}, rồi hồi lại buổi tối ${fromMin(eveningStart)}-${fromMin(eveningEnd)}. Đây là ước tính từ giấc ngủ, chưa phải số đo tập trung thật.`,
  };
}

/* ---------- Passive insights: existing data only, no extra questions ---------- */

const vi1 = (v) => String(round1(v)).replace(".", ",");
const signed = (v) => `${v > 0 ? "+" : ""}${vi1(v)}`;

function compareInsight({ key, title, a, b, aLabel, bLabel, unit, soWhat }) {
  if (a.length < EXPLAIN.insightMinEach || b.length < EXPLAIN.insightMinEach) return null;
  const ma = mean(a), mb = mean(b), diff = round1(ma - mb);
  const preliminary = Math.min(a.length, b.length) < EXPLAIN.insightSolidEach;
  return {
    key, title, n: a.length + b.length, preliminary,
    evidence: `${aLabel}: ${vi1(ma)}${unit} (${a.length} ngày). ${bLabel}: ${vi1(mb)}${unit} (${b.length} ngày). Chênh ${signed(diff)}${unit}.`,
    line: `${soWhat(diff)}${preliminary ? " Số ngày còn ít, xem là gợi ý ban đầu." : ""}`,
  };
}

/* Findings from data already collected. Each states its numbers and sample
   size; sparse groups are dropped, never filled in. Read-only. */
export function passiveInsights(history, today) {
  const days = history.filter((d) => d.date < today && d.date >= shiftKey(today, -90) && !d.override);
  const byDate = new Map(history.map((d) => [d.date, d]));
  const out = [];
  const push = (x) => { if (x) out.push(x); };

  // Sleep length vs same-morning recovery score.
  push(compareInsight({
    key: "sleep-length", title: "Ngủ dài hơn, hồi phục tốt hơn?",
    a: days.filter((d) => isNum(d.sleepHours) && d.sleepHours >= 7.5 && isNum(d.score)).map((d) => d.score),
    b: days.filter((d) => isNum(d.sleepHours) && d.sleepHours < 7 && isNum(d.score)).map((d) => d.score),
    aLabel: "Đêm ngủ từ 7,5 giờ, điểm sáng hôm sau", bLabel: "Đêm ngủ dưới 7 giờ", unit: " điểm",
    soWhat: (diff) => diff >= 3
      ? "Với cậu, ngủ đủ là đòn bẩy hồi phục rõ nhất: giữ mốc 7,5 giờ trở lên khi có thể."
      : diff <= -3
        ? "Ngủ dài chưa đi cùng điểm cao hơn trong dữ liệu của cậu, nên chất lượng và giờ ngủ đều đặn có thể quan trọng hơn độ dài."
        : "Độ dài giấc ngủ chưa tạo chênh lệch điểm rõ rệt ở cậu, đừng chỉ đuổi theo số giờ.",
  }));

  // Weekend vs weekday: social jetlag from wake times, plus score gap.
  const wakeOf = (d) => (isHHMM(d.wakeTime) ? toMin(d.wakeTime) : null);
  const weWake = days.filter((d) => isWeekend(d.date)).map(wakeOf).filter(isNum);
  const wdWake = days.filter((d) => !isWeekend(d.date)).map(wakeOf).filter(isNum);
  if (weWake.length >= EXPLAIN.insightMinEach && wdWake.length >= EXPLAIN.insightMinEach) {
    const jetlag = Math.round(median(weWake) - median(wdWake));
    push(compareInsight({
      key: "weekend", title: "Cuối tuần lệch nhịp bao nhiêu?",
      a: days.filter((d) => isWeekend(d.date) && isNum(d.score)).map((d) => d.score),
      b: days.filter((d) => !isWeekend(d.date) && isNum(d.score)).map((d) => d.score),
      aLabel: "Điểm cuối tuần", bLabel: "Điểm ngày thường", unit: " điểm",
      soWhat: () => Math.abs(jetlag) >= 60
        ? `Giờ dậy cuối tuần lệch ${Math.abs(jetlag)} phút so với ngày thường. Lệch trên 1 giờ thường làm sáng thứ Hai nặng hơn, giữ lệch dưới 1 giờ là đủ.`
        : `Giờ dậy cuối tuần chỉ lệch ${Math.abs(jetlag)} phút so với ngày thường, nhịp của cậu khá đều.`,
    }));
  }

  // Training load vs next-day score. Only days with a session/workout record
  // count, so an unlogged day is unknown, never assumed to be rest.
  const trainMin = (d) => isNum(d.session?.minutes) ? d.session.minutes
    : isNum(d.workout?.minutes) ? d.workout.minutes : null;
  const nextScore = (d) => {
    const n = byDate.get(shiftKey(d.date, 1));
    return n && !n.override && isNum(n.score) ? n.score : null;
  };
  push(compareInsight({
    key: "training", title: "Tập nặng hôm trước, hôm sau thế nào?",
    a: days.filter((d) => trainMin(d) != null && trainMin(d) >= 40).map(nextScore).filter(isNum),
    b: days.filter((d) => trainMin(d) != null && trainMin(d) < 40).map(nextScore).filter(isNum),
    aLabel: "Sau buổi tập từ 40 phút, điểm hôm sau", bLabel: "Sau buổi tập dưới 40 phút", unit: " điểm",
    soWhat: (diff) => diff <= -5
      ? "Buổi tập dài đang lấy của cậu điểm hồi phục hôm sau: đặt buổi nặng trước ngày nhẹ và ngủ sớm đêm đó."
      : diff >= 5
        ? "Cậu hồi phục tốt sau buổi tập dài, tải hiện tại có vẻ vừa sức."
        : "Tải tập hiện tại chưa làm điểm hôm sau đổi rõ rệt, cứ giữ tiến triển từ từ, nhất là cổ chân.",
  }));

  // Calendar busy load vs that night's sleep (sleep recorded next morning).
  const busyMin = (d) => Array.isArray(d.busy)
    ? d.busy.reduce((s, b) => s + Math.max(0, (b.end ?? 0) - (b.start ?? 0)), 0) : null;
  const nextSleep = (d) => {
    const n = byDate.get(shiftKey(d.date, 1));
    return n && !n.override && isNum(n.sleepHours) ? n.sleepHours : null;
  };
  push(compareInsight({
    key: "busy", title: "Ngày bận có ăn vào giấc ngủ?",
    a: days.filter((d) => busyMin(d) != null && busyMin(d) >= 360).map(nextSleep).filter(isNum),
    b: days.filter((d) => busyMin(d) != null && busyMin(d) < 180).map(nextSleep).filter(isNum),
    aLabel: "Đêm sau ngày bận từ 6 giờ, ngủ", bLabel: "Đêm sau ngày bận dưới 3 giờ", unit: " giờ",
    soWhat: (diff) => diff <= -0.4
      ? "Ngày bận đang cắt giấc ngủ của cậu: hôm bận, chốt giờ đi ngủ trước và để việc chưa xong sang sáng hôm sau."
      : "Ngày bận chưa làm giấc ngủ của cậu ngắn đi rõ rệt.",
  }));

  // Best vs worst recent mornings: what sleep preceded them.
  const scored = days.filter((d) => isNum(d.score) && isNum(d.sleepHours))
    .sort((x, y) => y.score - x.score);
  if (scored.length >= 12) {
    const top = scored.slice(0, 5), bottom = scored.slice(-5);
    push(compareInsight({
      key: "best-days", title: "Ngày tốt nhất của cậu bắt đầu thế nào?",
      a: top.map((d) => d.sleepHours), b: bottom.map((d) => d.sleepHours),
      aLabel: "Đêm trước 5 ngày điểm cao nhất, ngủ", bLabel: "Đêm trước 5 ngày điểm thấp nhất", unit: " giờ",
      soWhat: (diff) => diff >= 0.4
        ? "Những ngày tốt nhất của cậu gần như luôn bắt đầu bằng đêm ngủ dài hơn. Muốn ngày mai tốt, việc quan trọng nhất là tối nay."
        : "Ngày tốt và ngày kém của cậu không khác nhau nhiều về độ dài giấc ngủ, nên hãy nhìn thêm giờ ngủ đều đặn và tải tập hôm trước.",
    }));
  }

  if (!out.length) {
    return [{
      key: "not-enough", title: "Phân tích từ dữ liệu sẵn có", n: days.length, preliminary: true,
      evidence: `Hiện có ${days.length} ngày dữ liệu dùng được trong 90 ngày qua.`,
      line: "Chưa đủ dữ liệu để rút ra mẫu hình đáng tin. App tự phân tích thêm khi dữ liệu đồng bộ đủ ngày, cậu không cần làm gì thêm.",
    }];
  }
  return out.slice(0, 5);
}
