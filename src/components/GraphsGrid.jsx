/* M12 - Graphs grid: 7-day HRV and resting HR lines, sleep bars against the learned need,
   score contributors, the 30-day heatmap, handstand progress and football return. Numbers
   first, one short line per card at most. */
import React from "react";
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine, Cell,
} from "recharts";
import { Hand, Trophy } from "lucide-react";
import { pickRung, shiftKey } from "../engine.js";
import { tone } from "../theme.js";

const tooltipStyle = {
  background: tone("#0f172a"), border: `1px solid ${tone("rgba(255,255,255,0.1)")}`,
  borderRadius: 10, fontSize: 12,
};

function GraphCard({ title, value, unit, delta, children, glance }) {
  return (
    <section className="m12-card p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">{title}</h3>
        {delta != null && <span className={`font-mono text-xs tabular-nums ${delta >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{delta > 0 ? "+" : ""}{String(delta).replace(".", ",")}</span>}
      </div>
      <p className="mt-1 font-display text-3xl font-semibold tabular-nums text-slate-100">{value}<span className="ml-0.5 text-base text-slate-500">{unit}</span></p>
      <div className="mt-2 h-28">{children}</div>
      {glance && <p className="mt-2 line-clamp-2 min-h-[2.5rem] text-[13px] leading-snug text-slate-400">{glance}</p>}
    </section>
  );
}

const delta7 = (xs) => {
  const nums = xs.filter((v) => v != null);
  return nums.length >= 2 ? Math.round((nums[nums.length - 1] - nums[0]) * 10) / 10 : null;
};

export default function GraphsGrid({ series7, parts, heatmap, handstand, football, ankleCleared = false, sleepNeedH = 8, selectedLabel, glance = {} }) {
  const last = series7[series7.length - 1] || {};
  const hrvDelta = delta7(series7.map((d) => d.hrv));
  const rhrDelta = delta7(series7.map((d) => d.rhr));
  const sleepDelta = delta7(series7.map((d) => d.sleepHours));
  const hp = handstand?.progress;
  const nextRung = hp ? pickRung("handstand", Math.min(6, hp.rung + 1), {}) : null;

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <GraphCard title="HRV 7 ngày" value={last.hrv ?? "-"} unit="ms" delta={hrvDelta} glance={glance.hrv}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={series7} margin={{ top: 6, right: 6, left: -26, bottom: 0 }}>
            <defs>
              <linearGradient id="m12hrv" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={tone("#22e58b")} stopOpacity={0.35} />
                <stop offset="100%" stopColor={tone("#22e58b")} stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="label" tick={{ fill: tone("#64748b"), fontSize: 10 }} axisLine={false} tickLine={false} />
            <YAxis domain={["dataMin - 8", "dataMax + 8"]} tick={{ fill: tone("#64748b"), fontSize: 10 }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${v} ms`, "HRV"]} />
            <Area isAnimationActive={false} type="monotone" dataKey="hrv" stroke={tone("#22e58b")} strokeWidth={2.5} fill="url(#m12hrv)" connectNulls
              dot={{ r: 3, fill: tone("#0f172a"), stroke: tone("#22e58b"), strokeWidth: 2 }} />
          </AreaChart>
        </ResponsiveContainer>
      </GraphCard>

      <GraphCard title="Nhịp tim nghỉ" value={last.rhr ?? "-"} unit="bpm" delta={rhrDelta != null ? -rhrDelta : null} glance={glance.rhr}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={series7} margin={{ top: 6, right: 6, left: -26, bottom: 0 }}>
            <defs>
              <linearGradient id="m12rhr" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={tone("#fb5a6e")} stopOpacity={0.3} />
                <stop offset="100%" stopColor={tone("#fb5a6e")} stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="label" tick={{ fill: tone("#64748b"), fontSize: 10 }} axisLine={false} tickLine={false} />
            <YAxis domain={["dataMin - 4", "dataMax + 4"]} tick={{ fill: tone("#64748b"), fontSize: 10 }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${v} bpm`, "Nhịp tim nghỉ"]} />
            <Area isAnimationActive={false} type="monotone" dataKey="rhr" stroke={tone("#fb5a6e")} strokeWidth={2.5} fill="url(#m12rhr)" connectNulls
              dot={{ r: 3, fill: tone("#0f172a"), stroke: tone("#fb5a6e"), strokeWidth: 2 }} />
          </AreaChart>
        </ResponsiveContainer>
      </GraphCard>

      <GraphCard title="Giấc ngủ" value={last.sleepHours != null ? String(last.sleepHours).replace(".", ",") : "-"} unit="giờ" delta={sleepDelta} glance={glance.sleepHours}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={series7} margin={{ top: 6, right: 6, left: -26, bottom: 0 }}>
            <XAxis dataKey="label" tick={{ fill: tone("#64748b"), fontSize: 10 }} axisLine={false} tickLine={false} />
            <YAxis domain={[0, 10]} ticks={[0, 5, 10]} tick={{ fill: tone("#64748b"), fontSize: 10 }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${String(v).replace(".", ",")} giờ`, "Ngủ"]} />
            <ReferenceLine y={sleepNeedH} stroke={tone("#facc15")} strokeDasharray="4 4" strokeOpacity={0.7} />
            <Bar isAnimationActive={false} dataKey="sleepHours" radius={[4, 4, 0, 0]}>
              {series7.map((d) => <Cell key={d.date} fill={tone(d.sleepHours >= sleepNeedH ? "#22e58b" : "#22d3ee")} fillOpacity={0.85} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </GraphCard>

      <section className="m12-card p-4 sm:p-5">
        <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">Yếu tố điểm{selectedLabel ? ` · ${selectedLabel}` : ""}</h3>
        <div className="mt-3 space-y-3">
          {parts.map((p) => (
            <div key={p.key}>
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">{p.labelVi}</span>
                <span className="font-mono tabular-nums text-slate-400">{Math.round(p.value * 100)}</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-700/50">
                <div className="h-full rounded-full transition-all duration-700" style={{ width: `${p.value * 100}%`, background: tone(p.color) }} />
              </div>
            </div>
          ))}
        </div>
        <p className="mt-3 font-mono text-[11px] text-slate-500">Ngủ 35 · HRV/Nhịp tim 35 · Đau mỏi 20 · Năng lượng 10</p>
      </section>

      <section className="m12-card p-4 sm:p-5">
        <div className="flex items-baseline justify-between">
          <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">30 ngày</h3>
          <span className="font-mono text-[11px] text-slate-500">chấm nhỏ = ước tính</span>
        </div>
        <div className="mt-3 grid grid-cols-10 gap-1.5" role="img" aria-label="Bản đồ nhiệt điểm 30 ngày">
          {heatmap.map((d) => (
            <span key={d.date} title={`${d.date}: ${d.score ?? "chưa có điểm"}${d.estimated ? " (ước tính)" : ""}`}
              className="relative aspect-square rounded-[4px]"
              style={{
                background: d.score == null ? "rgba(148,163,184,0.12)"
                  : tone(d.score >= 80 ? "#22e58b" : d.score >= 50 ? "#facc15" : "#fb5a6e"),
                opacity: d.score == null ? 1 : 0.35 + (d.score / 100) * 0.65,
                outline: d.isToday ? `2px solid ${tone("#22d3ee")}` : "none", outlineOffset: 1,
              }}>
              {d.estimated && <span className="absolute bottom-[2px] right-[2px] h-1 w-1 rounded-full bg-white/80" />}
            </span>
          ))}
        </div>
        <div className="mt-2 flex justify-between font-mono text-[10px] text-slate-500">
          <span>{heatmap[0]?.date.slice(5)}</span><span>Hôm nay</span>
        </div>
      </section>

      <section className="m12-card p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Hand size={15} className="text-cyan-300" />
          <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">Handstand</h3>
        </div>
        <p className="mt-1 font-display text-3xl font-semibold tabular-nums text-slate-100">{hp?.rung ?? 1}<span className="text-base text-slate-500">/6</span></p>
        <div className="mt-2 flex gap-1.5" role="img" aria-label={`Bậc ${hp?.rung ?? 1} trên 6`}>
          {[1, 2, 3, 4, 5, 6].map((r) => (
            <span key={r} className="h-2 flex-1 rounded-full" style={{ background: r <= (hp?.rung ?? 1) ? tone("#22e58b") : "rgba(148,163,184,0.2)" }} />
          ))}
        </div>
        <p className="mt-2 text-sm text-slate-300">{hp?.rungName ?? "Bắt đầu bậc 1"}</p>
        <p className="text-xs text-slate-400">
          {hp?.bestHoldSec != null ? `Giữ tốt nhất ${hp.bestHoldSec} giây · ${hp.sessionsThisWeek} buổi tuần này` : "Chưa ghi buổi nào"}
          {nextRung && hp?.rung < 6 ? ` · Bậc tiếp: ${nextRung.name}` : ""}
        </p>
        <div className="mt-4 border-t border-white/[0.06] pt-3">
          <div className="flex items-center gap-2">
            <Trophy size={15} className="text-cyan-300" />
            <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">Trở lại bóng đá</h3>
          </div>
          <div className="mt-2 flex items-center gap-1.5" role="img" aria-label={ankleCleared ? "Đủ 5 trên 5 tiêu chí" : "Chưa đủ tiêu chí"}>
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className="h-2.5 w-2.5 rounded-full" style={{ background: ankleCleared ? tone("#22e58b") : "rgba(148,163,184,0.25)" }} />
            ))}
            <span className="ml-1 font-mono text-xs tabular-nums text-slate-300">{ankleCleared ? "5/5" : "0/5"}</span>
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            {ankleCleared ? "Đủ tiêu chí trở lại sân." : "5 tiêu chí trở lại sân theo dõi ở trang phục hồi, chưa ghi vào Nhịp nên Zone 2 vẫn nhẹ cổ chân."}
          </p>
          <p className="text-xs text-slate-500">
            {football?.matchesLogged ?? 0} trận đã ghi
            {football?.recoveryH != null
              ? ` · Hồi phục sau trận khoảng ${football.recoveryH} giờ (học từ ${football.matchesLearnedFrom} trận)`
              : ` · Chưa học được thời gian hồi phục sau trận: ${football?.matchesLearnedFrom ?? 0}/${football?.needed ?? 4} trận`}
          </p>
        </div>
      </section>
    </div>
  );
}

export const buildSeries7 = (history, endDate, todayLive = null) => {
  const byDate = new Map(history.map((h) => [h.date, h]));
  return Array.from({ length: 7 }, (_, i) => {
    const date = shiftKey(endDate, i - 6);
    const rec = byDate.get(date);
    const live = todayLive && date === todayLive.date ? todayLive : null;
    return {
      date,
      label: ["CN", "T2", "T3", "T4", "T5", "T6", "T7"][new Date(`${date}T12:00:00`).getDay()],
      hrv: live?.hrv ?? rec?.hrv ?? null,
      rhr: live?.rhr ?? rec?.rhr ?? null,
      sleepHours: live?.sleepHours ?? rec?.sleepHours ?? null,
      score: live?.score ?? rec?.score ?? null,
    };
  });
};

export const buildHeatmap = (history, today, todayScore = null) => {
  const byDate = new Map(history.map((h) => [h.date, h]));
  return Array.from({ length: 30 }, (_, i) => {
    const date = shiftKey(today, i - 29);
    const rec = byDate.get(date);
    return {
      date,
      score: date === today ? todayScore ?? rec?.score ?? null : rec?.score ?? null,
      estimated: !!rec?.scoreEstimated,
      isToday: date === today,
    };
  });
};
