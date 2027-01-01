import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const measure = () => setWidth(Math.round(node.getBoundingClientRect().width) || 640);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Round numbers for an axis, from `low` up to at least `high`. */
export function ticks(low: number, high: number, count = 4): number[] {
  const span = high - low || Math.abs(high) || 1;
  const rough = span / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((size) => size * power).find((size) => size >= rough * 0.999) ?? power * 10;
  const start = Math.floor(low / step + 1e-9) * step;
  const out: number[] = [];
  for (let index = 0; index < 20; index += 1) {
    const value = start + index * step;
    out.push(Number(value.toPrecision(12)));
    if (value >= high - step * 1e-6) break;
  }
  return out;
}

export type Tone = 'spent' | 'in' | 'accent' | 'quiet';

interface Reference {
  value: number;
  label: string;
}

interface ChartProps {
  /** Read out in place of the picture. */
  label: string;
  format: (value: number) => string;
  /** Shorter numbers for the axis. */
  axis?: (value: number) => string;
  reference?: Reference | null;
  height?: number;
  /** The same numbers as a table. */
  table: { head: string[]; rows: string[][] };
}

interface TooltipRow {
  tone: Tone | 'line';
  name: string;
  value: string;
}

function Tooltip({ x, width, title, rows }: { x: number; width: number; title: string; rows: TooltipRow[] }) {
  const right = x > width * 0.55;
  return (
    <div className="tip" style={right ? { right: Math.max(0, width - x + 12) } : { left: x + 12 }} aria-hidden="true">
      <p>{title}</p>
      {rows.map((row) => (
        <div key={row.name}><i className={`key key-${row.tone}`} aria-hidden="true" /><strong>{row.value}</strong><span>{row.name}</span></div>
      ))}
    </div>
  );
}

export function Legend({ items }: { items: ReadonlyArray<readonly [Tone | 'line', string]> }) {
  return (
    <ul className="legend">
      {items.map(([tone, name]) => <li key={name}><i className={`key key-${tone}`} aria-hidden="true" />{name}</li>)}
    </ul>
  );
}

function ChartTable({ table }: { table: ChartProps['table'] }) {
  return (
    <details className="as-table">
      <summary>Show the numbers</summary>
      <div className="table-scroll">
        <table>
          <thead><tr>{table.head.map((cell, index) => <th key={cell} scope="col" className={index ? 'num' : undefined}>{cell}</th>)}</tr></thead>
          <tbody>
            {table.rows.map((row, rowIndex) => (
              <tr key={`${row[0]}-${rowIndex}`}>
                {row.map((cell, index) => (index === 0 ? <th key={table.head[index]} scope="row">{cell}</th> : <td key={table.head[index]} className="num">{cell}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Text widths are only needed roughly, to leave room for the axis. */
const textWidth = (text: string) => text.length * 7 + 10;

interface FrameProps extends ChartProps {
  low: number;
  high: number;
  count: number;
  /** Where each position sits, given the drawing width. */
  place: (index: number, left: number, right: number) => number;
  draw: (frame: { x: (index: number) => number; y: (value: number) => number; left: number; right: number; top: number; bottom: number; active: number | null }) => ReactNode;
  xLabels: ReadonlyArray<{ at: number; text: string }>;
  tip: (index: number) => { title: string; rows: TooltipRow[] };
  crosshair?: boolean;
}

function Frame({ label, format, axis = format, reference, height = 230, table, low, high, count, place, draw, xLabels, tip, crosshair }: FrameProps) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const hint = useId();
  const marks = ticks(low, high);
  const [min, max] = [marks[0], marks[marks.length - 1]];
  const names = marks.map(axis);
  const left = Math.max(...names.map(textWidth));
  const right = Math.max(left + 60, width - 14);
  const top = 14;
  const bottom = height - 28;
  const x = (index: number) => place(index, left, right);
  const y = (value: number) => bottom - ((value - min) / (max - min || 1)) * (bottom - top);

  // Drop labels that would run into each other, keeping the last one.
  const shown: Array<{ at: number; text: string }> = [];
  for (const item of [...xLabels].reverse()) {
    const last = shown[shown.length - 1];
    const room = last ? x(last.at) - x(item.at) : Infinity;
    if (room >= (textWidth(item.text) + textWidth(last?.text ?? '')) / 2) shown.push(item);
  }

  const find = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = event.clientX - box.left;
    let best = 0;
    for (let index = 1; index < count; index += 1) if (Math.abs(x(index) - at) < Math.abs(x(best) - at)) best = index;
    setActive(best);
  };
  const keys = (event: KeyboardEvent) => {
    const move: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, Home: -count, End: count };
    if (event.key === 'Escape') setActive(null);
    if (!(event.key in move)) return;
    event.preventDefault();
    setActive((current) => Math.min(count - 1, Math.max(0, (current ?? (move[event.key] > 0 ? -1 : count)) + move[event.key])));
  };

  return (
    <figure className="chart">
      <div className="chart-box" ref={ref} style={{ height }}>
        {width > 0 && count > 0 && (
          <svg
            width={width} height={height} role="img" tabIndex={0} aria-label={label} aria-describedby={hint}
            onPointerMove={find} onPointerDown={find} onPointerLeave={() => setActive(null)} onKeyDown={keys} onBlur={() => setActive(null)}
          >
            {marks.map((value, index) => (
              <g key={value}>
                <line x1={left} x2={right} y1={y(value)} y2={y(value)} className={value === min ? 'axis' : 'grid'} />
                <text x={left - 8} y={y(value)} dy="0.32em" textAnchor="end">{names[index]}</text>
              </g>
            ))}
            {shown.map((item) => {
              const half = textWidth(item.text) / 2 - 4;
              return <text key={item.at} x={Math.min(Math.max(x(item.at), left + half - 8), Math.max(right - half + 12, left))} y={height - 8} textAnchor="middle">{item.text}</text>;
            })}
            {crosshair && active !== null && <line x1={x(active)} x2={x(active)} y1={top} y2={bottom} className="crosshair" />}
            {draw({ x, y, left, right, top, bottom, active })}
            {reference && reference.value <= max && reference.value >= min && (
              <g>
                <line x1={left} x2={right} y1={y(reference.value)} y2={y(reference.value)} className="reference" />
                <text x={left + 6} y={y(reference.value) - 6} className="reference-label">{reference.label}</text>
              </g>
            )}
          </svg>
        )}
        {active !== null && width > 0 && <Tooltip x={x(active)} width={width} {...tip(active)} />}
      </div>
      <p id={hint} className="sr-only">Use the left and right arrow keys to read each value.</p>
      <ChartTable table={table} />
    </figure>
  );
}

export interface Line {
  name: string;
  tone: Tone;
  /** One value per position, or null where there is none. */
  values: ReadonlyArray<number | null>;
  /** Show a dot on every point, for a handful of real measurements. `only` leaves out the line. */
  dots?: boolean | 'only';
}

/** Lines over time. `at` places the points when they aren't evenly spaced, such as real dates. */
export function LineChart({ lines, titles, at, xLabels, fromZero = true, ...props }: ChartProps & {
  lines: readonly Line[];
  titles: readonly string[];
  at?: readonly number[];
  xLabels: ReadonlyArray<{ at: number; text: string }>;
  fromZero?: boolean;
}) {
  const values = lines.flatMap((line) => line.values.filter((value): value is number => value !== null));
  if (props.reference) values.push(props.reference.value);
  const high = Math.max(...values, fromZero ? 1 : -Infinity);
  const low = fromZero ? 0 : Math.min(...values);
  const count = titles.length;
  const place = (index: number, left: number, right: number) => {
    if (!at) return count > 1 ? left + (index / (count - 1)) * (right - left) : (left + right) / 2;
    const span = at[count - 1] - at[0];
    return span > 0 ? left + ((at[index] - at[0]) / span) * (right - left) : (left + right) / 2;
  };

  return (
    <Frame
      {...props} low={low} high={high} count={count} place={place} xLabels={xLabels} crosshair
      tip={(index) => ({
        title: titles[index],
        rows: [
          ...lines.flatMap((line) => {
            const value = line.values[index];
            return value === null || value === undefined ? [] : [{ tone: line.tone, name: line.name, value: props.format(value) }];
          }),
          ...(props.reference ? [{ tone: 'line' as const, name: props.reference.label, value: props.format(props.reference.value) }] : []),
        ],
      })}
      draw={({ x, y, active }) => lines.map((line) => {
        const points = line.values.flatMap((value, index) => (value === null ? [] : [{ index, value }]));
        const path = points.map((point, order) => {
          const joined = order > 0;
          return `${joined ? 'L' : 'M'}${x(point.index).toFixed(1)},${y(point.value).toFixed(1)}`;
        }).join('');
        const end = points[points.length - 1];
        return (
          <g key={line.name} className={`tone-${line.tone}`}>
            {line.dots !== 'only' && <path d={path} className="line" />}
            {(line.dots ? points : end && line.tone !== 'quiet' ? [end] : []).map((point) => (
              <circle key={point.index} cx={x(point.index)} cy={y(point.value)} r={4.5} className="dot" />
            ))}
            {active !== null && line.values[active] !== null && line.values[active] !== undefined && (
              <circle cx={x(active)} cy={y(line.values[active]!)} r={5.5} className="dot" />
            )}
          </g>
        );
      })}
    />
  );
}

export interface ColumnSet {
  name: string;
  tone: Tone;
  values: readonly number[];
}

/** A rounded top on a square base, so the bar visibly grows from the axis. */
function column(x: number, y: number, width: number, base: number) {
  const height = base - y;
  const round = Math.min(4, width / 2, Math.max(0, height));
  return `M${x},${base}V${y + round}Q${x},${y} ${x + round},${y}H${x + width - round}Q${x + width},${y} ${x + width},${y + round}V${base}Z`;
}

export function ColumnChart({ sets, names, titles = names, ...props }: ChartProps & { sets: readonly ColumnSet[]; names: readonly string[]; titles?: readonly string[] }) {
  const high = Math.max(1, ...sets.flatMap((set) => set.values), props.reference?.value ?? 0);
  const count = names.length;
  const place = (index: number, left: number, right: number) => left + ((index + 0.5) / count) * (right - left);
  return (
    <Frame
      {...props} low={0} high={high} count={count} place={place} xLabels={names.map((text, at) => ({ at, text }))}
      tip={(index) => ({
        title: titles[index],
        rows: [
          ...sets.map((set) => ({ tone: set.tone, name: set.name, value: props.format(set.values[index]) })),
          ...(props.reference ? [{ tone: 'line' as const, name: props.reference.label, value: props.format(props.reference.value) }] : []),
        ],
      })}
      draw={({ x, y, left, right, bottom, top, active }) => {
        const band = (right - left) / count;
        const width = Math.min(24, Math.max(3, (band * 0.72 - (sets.length - 1) * 2) / sets.length));
        const group = sets.length * width + (sets.length - 1) * 2;
        return names.map((name, index) => (
          <g key={name + index}>
            {active === index && <rect x={x(index) - band / 2} y={top} width={band} height={bottom - top} className="band" />}
            {sets.map((set, order) => (set.values[index] > 0
              ? <path key={set.name} d={column(x(index) - group / 2 + order * (width + 2), y(set.values[index]), width, bottom)} className={`bar tone-${set.tone}`} />
              : null))}
          </g>
        ));
      }}
    />
  );
}

/** Names, bars and figures lined up, longest first. The figure is always written out. */
export function BarList({ rows }: { rows: ReadonlyArray<{ id: string; name: ReactNode; value: number; text: string; detail?: ReactNode }> }) {
  const most = Math.max(...rows.map((row) => row.value), 1);
  return (
    <ul className="bars">
      {rows.map((row) => (
        <li key={row.id}>
          <span className="bars-name">{row.name}</span>
          <span className="bars-track" aria-hidden="true"><i style={{ width: `${Math.max(0, (row.value / most) * 100)}%` }} /></span>
          <span className="bars-value"><strong>{row.text}</strong>{row.detail && <small>{row.detail}</small>}</span>
        </li>
      ))}
    </ul>
  );
}

/** Progress toward a limit. Past it, the words beside the bar say so too. */
export function Meter({ value, limit, label, goal }: { value: number; limit: number; label: string; goal?: boolean }) {
  const share = limit > 0 ? value / limit : 0;
  const tone = goal ? 'good' : share > 1 ? 'over' : share >= 0.9 ? 'near' : 'fine';
  return (
    <span className={`meter meter-${tone}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={Math.max(limit, 1)} aria-valuenow={Math.min(value, limit)} aria-valuetext={`${Math.round(share * 100)}%`}>
      <i style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }} />
    </span>
  );
}
