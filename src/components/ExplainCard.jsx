/* M13 - "Chỉ số của cậu": each core metric today, vs the same day last week,
   vs the owner's own previous-30-day average, with one plain meaning line.
   Below it, the focus window estimate with its basis stated. Owner only:
   the focus window works from exact wake times, so visitors never see it. */
import React, { useMemo } from "react";
import { Compass, Info } from "lucide-react";
import { metricExplainers, focusWindow } from "../engine.js";

const VERDICT_STYLE = {
  good: "text-emerald-300",
  neutral: "text-slate-400",
  watch: "text-amber-300",
};
const VERDICT_LABEL = {
  good: "tốt hơn mức thường",
  neutral: "quanh mức thường",
  watch: "kém hơn mức thường",
};

function Delta({ text, unit, goodWhenUp }) {
  if (text == null) return <span className="text-slate-500">chưa đủ dữ liệu</span>;
  const n = Number(text.replace(",", "."));
  const arrow = n > 0 ? "▲" : n < 0 ? "▼" : "=";
  const tone = n === 0 ? "text-slate-400" : (n > 0) === goodWhenUp ? "text-emerald-300" : "text-rose-300";
  return (
    <span className={`font-mono tabular-nums ${tone}`}>
      {arrow} {n > 0 ? "+" : ""}{text}{unit ? ` ${unit}` : ""}
    </span>
  );
}

export default function ExplainCard({ history, today, current, chronotypeMin = null, chronotypeType = null }) {
  const rows = useMemo(() => metricExplainers(history, today, current), [history, today, current]);
  const focus = useMemo(
    () => focusWindow(history, today, { chronotypeMin, chronotypeType }),
    [history, today, chronotypeMin, chronotypeType]);

  return (
    <section className="m12-card p-5 sm:p-6" aria-label="Chỉ số của cậu">
      <div className="flex items-center gap-2">
        <Info size={16} className="text-cyan-300" />
        <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">Chỉ số của cậu</h2>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        So với chính cậu: cùng ngày tuần trước và trung bình 30 ngày trước hôm nay.
      </p>

      <div className="mt-4 divide-y divide-white/[0.06]">
        {rows.map((r) => (
          <div key={r.key} className="py-3 first:pt-1 last:pb-1">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="min-w-28 text-sm font-semibold text-slate-200">{r.label}</span>
              <span className="font-display text-2xl font-semibold tabular-nums text-slate-100">
                {r.valueText ?? "-"}
                <span className="ml-0.5 text-sm text-slate-500">{r.unit}</span>
              </span>
              {r.verdict && (
                <span className={`text-xs ${VERDICT_STYLE[r.verdict]}`}>{VERDICT_LABEL[r.verdict]}</span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-400">
              <span>7 ngày trước: <Delta text={r.delta7Text} unit={r.unit === "/10" || r.unit === "/5" ? "" : r.unit} goodWhenUp={r.higherBetter} /></span>
              <span>
                Trung bình 30 ngày{r.avg30Text ? ` (${r.avg30Text}${r.unit ? ` ${r.unit}` : ""}, ${r.days30} ngày)` : ""}:{" "}
                <Delta text={r.delta30Text} unit={r.unit === "/10" || r.unit === "/5" ? "" : r.unit} goodWhenUp={r.higherBetter} />
              </span>
            </div>
            <p className="mt-1 text-sm leading-snug text-slate-300">{r.meaning}</p>
            {r.todayLine && <p className="mt-0.5 text-sm leading-snug text-slate-400">{r.todayLine}</p>}
            {!r.enough && (
              <p className="mt-0.5 text-xs text-slate-500">Chưa đủ dữ liệu để so sánh chỉ số này, đồng bộ thêm vài ngày nữa sẽ có.</p>
            )}
          </div>
        ))}
      </div>

      <div className="mt-4 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4">
        <div className="flex items-center gap-2">
          <Compass size={15} className="text-cyan-300" />
          <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">Khung giờ tập trung</h3>
        </div>
        <p className="mt-1.5 text-sm leading-snug text-slate-300">{focus.line}</p>
        {focus.status !== "rated" && (
          <p className="mt-1 text-xs leading-snug text-slate-500">
            Muốn số thật thay cho ước tính: thêm vào Shortcut buổi sáng hai câu hỏi chấm tập trung hôm qua,
            buổi sáng và chiều-tối, mỗi câu 1-5, rồi gửi kèm link đồng bộ dạng fam=4 và fpm=3.
            Đủ 10 ngày có cả hai, thẻ này tự chuyển sang số cậu tự chấm
            {focus.ratedN ? ` (đang có ${focus.ratedN}/${focus.ratedNeeded} ngày)` : ""}.
          </p>
        )}
      </div>
    </section>
  );
}
