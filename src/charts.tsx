import { useState } from 'react';
import { formatCurrency } from './finance';

export interface DonutDatum {
  id: string;
  label: string;
  value: number;
  color: string;
  count?: number;
}

export function DonutChart({
  data,
  centerLabel,
  centerSub,
  onSelect,
  selectedId,
  size = 220,
}: {
  data: DonutDatum[];
  centerLabel: string;
  centerSub?: string;
  onSelect?: (id: string) => void;
  selectedId?: string | null;
  size?: number;
}) {
  const [hovered, setHovered] = useState<DonutDatum | null>(null);
  const positive = data.filter((d) => d.value > 0);
  const total = positive.reduce((s, d) => s + d.value, 0);

  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.37;
  const strokeWidth = size * 0.145;
  const circumference = 2 * Math.PI * radius;

  if (total <= 0) {
    return (
      <div className="donut-empty" style={{ width: size, height: size }}>
        <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size}>
          <circle cx={cx} cy={cy} r={radius} fill="none" stroke="var(--rule)" strokeWidth={strokeWidth} />
        </svg>
        <div className="donut-center">
          <strong className="tnum">$0</strong>
          <span>No data</span>
        </div>
      </div>
    );
  }

  let offset = 0;
  const active = hovered ?? (selectedId ? positive.find((d) => d.id === selectedId) ?? null : null);

  return (
    <div className="donut-wrap" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={centerLabel}>
        {positive.map((item) => {
          const frac = item.value / total;
          const dash = Math.max(frac * circumference - (positive.length > 1 ? 2 : 0), 1);
          const dashOffset = -offset;
          offset += frac * circumference;
          const isFocus = active?.id === item.id;
          return (
            <circle
              key={item.id}
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke={item.color}
              strokeWidth={isFocus ? strokeWidth + 6 : strokeWidth}
              strokeDasharray={`${dash} ${circumference}`}
              strokeDashoffset={dashOffset}
              transform={`rotate(-90 ${cx} ${cy})`}
              className="donut-slice"
              opacity={active && !isFocus ? 0.45 : 1}
              onMouseEnter={() => setHovered(item)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => onSelect?.(item.id)}
            />
          );
        })}
      </svg>
      <div className="donut-center">
        <strong className="tnum">{active ? formatCurrency(active.value) : centerLabel}</strong>
        <span>
          {active
            ? `${active.label} · ${((active.value / total) * 100).toFixed(0)}%`
            : centerSub ?? 'Total'}
        </span>
      </div>
    </div>
  );
}

export function MonthlyBarChart({
  data,
}: {
  data: Array<{ month: string; label: string; income: number; expense: number; net: number }>;
}) {
  const maxVal = Math.max(100, ...data.flatMap((d) => [d.income, d.expense]));
  const width = 460;
  const height = 185;
  const padL = 44;
  const padB = 28;
  const padT = 12;
  const plotW = width - padL - 10;
  const plotH = height - padB - padT;
  const groupW = plotW / Math.max(1, data.length);
  const barW = Math.min(22, groupW * 0.34);

  const ticks = [0, 0.5, 1];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" role="img" aria-label="Monthly income versus expenses">
      {ticks.map((t) => {
        const y = padT + plotH * (1 - t);
        const val = maxVal * t;
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={width - 8} y2={y} stroke="var(--rule)" strokeDasharray="3 4" />
            <text x={padL - 8} y={y + 4} textAnchor="end" className="chart-axis-text">
              {val >= 1000 ? `$${(val / 1000).toFixed(1)}k` : `$${Math.round(val)}`}
            </text>
          </g>
        );
      })}
      {data.map((d, idx) => {
        const cx = padL + groupW * idx + groupW / 2;
        const incH = (d.income / maxVal) * plotH;
        const expH = (d.expense / maxVal) * plotH;
        return (
          <g key={d.month}>
            <rect
              x={cx - barW - 2}
              y={padT + plotH - incH}
              width={barW}
              height={Math.max(incH, 0)}
              rx={4}
              fill="var(--emerald)"
              opacity={0.9}
            >
              <title>{`${d.month} Income: ${formatCurrency(d.income)}`}</title>
            </rect>
            <rect
              x={cx + 2}
              y={padT + plotH - expH}
              width={barW}
              height={Math.max(expH, 0)}
              rx={4}
              fill="var(--coral)"
              opacity={0.85}
            >
              <title>{`${d.month} Expense: ${formatCurrency(d.expense)}`}</title>
            </rect>
            <text x={cx} y={height - 8} textAnchor="middle" className="chart-axis-text">
              {d.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function Sparkline({
  values,
  color = 'var(--emerald)',
  overlay,
  width = 160,
  height = 42,
}: {
  values: number[];
  color?: string;
  overlay?: number[];
  width?: number;
  height?: number;
}) {
  const all = [...values, ...(overlay ?? [])].filter((v) => Number.isFinite(v));
  if (all.length < 2) {
    return <span className="muted-tiny">—</span>;
  }
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const toPath = (arr: number[]) =>
    arr
      .map((v, i) => {
        const x = (i / Math.max(1, arr.length - 1)) * (width - 8) + 4;
        const y = height - 6 - ((v - min) / span) * (height - 12);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="sparkline-svg" aria-hidden="true">
      {overlay && overlay.length >= 2 && (
        <path d={toPath(overlay)} fill="none" stroke="var(--amber)" strokeWidth="1.6" strokeDasharray="3 3" opacity="0.8" />
      )}
      <path d={toPath(values)} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SpendingVelocityChart({
  transactions,
  monthKey,
  budgetCap,
}: {
  transactions: Array<{ date: string; kind: string; amountUsd: number }>;
  monthKey: string;
  budgetCap: number;
}) {
  const [y, m] = monthKey.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const daily = new Array<number>(daysInMonth).fill(0);
  for (const t of transactions) {
    if (t.kind !== 'expense' || !t.date.startsWith(monthKey)) continue;
    const day = Number(t.date.slice(8, 10));
    if (day >= 1 && day <= daysInMonth) daily[day - 1] += t.amountUsd;
  }
  const cumulative: number[] = [];
  let sum = 0;
  for (let i = 0; i < daysInMonth; i += 1) {
    sum += daily[i];
    cumulative.push(sum);
  }
  const maxVal = Math.max(budgetCap, sum, 100);
  const width = 460;
  const height = 160;
  const padL = 44;
  const padB = 24;
  const padT = 12;
  const plotW = width - padL - 10;
  const plotH = height - padB - padT;

  const actualPath = cumulative
    .map((v, i) => {
      const x = padL + (i / Math.max(1, daysInMonth - 1)) * plotW;
      const py = padT + plotH - (v / maxVal) * plotH;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${py.toFixed(1)}`;
    })
    .join(' ');
  const paceY = padT + plotH - (budgetCap / maxVal) * plotH;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" role="img" aria-label="Cumulative spending velocity versus budget pace">
      <line x1={padL} y1={padT + plotH} x2={width - 10} y2={padT + plotH} stroke="var(--rule)" />
      <line x1={padL} y1={padT} x2={width - 10} y2={padT} stroke="var(--rule)" strokeDasharray="3 4" />
      <line x1={padL} y1={padT + plotH} x2={width - 10} y2={paceY} stroke="var(--amber)" strokeWidth="1.6" strokeDasharray="5 4" />
      <path d={actualPath} fill="none" stroke={sum > budgetCap ? 'var(--coral)' : 'var(--emerald)'} strokeWidth="2.6" strokeLinecap="round" />
      <text x={padL - 6} y={padT + 4} textAnchor="end" className="chart-axis-text">
        ${Math.round(maxVal)}
      </text>
      <text x={padL - 6} y={padT + plotH + 4} textAnchor="end" className="chart-axis-text">
        $0
      </text>
      <text x={padL} y={height - 6} className="chart-axis-text">Day 1</text>
      <text x={width - 10} y={height - 6} textAnchor="end" className="chart-axis-text">Day {daysInMonth}</text>
    </svg>
  );
}
