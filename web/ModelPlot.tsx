import { useEffect, useRef, useState } from "react";
import { colors, type Key, type Row } from "./history.ts";
export const value = (n?: number) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 1 });
export function Plot({
  rows,
  selected,
  show,
  step,
  onPick,
  label,
}: {
  rows: Row[];
  selected: Row;
  show: Key[];
  step: number;
  onPick: (t: number) => void;
  label: (t: number) => string;
}) {
  const wrapper = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(800);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      resize(Math.max(270, Math.floor(entry.contentRect.width))),
    );
    observer.observe(wrapper.current!);
    return () => observer.disconnect();
  }, []);
  const h = heightFor(width),
    left = width < 500 ? 60 : 82,
    right = width - 16,
    bottom = h - 45,
    top = 18;
  const a = rows[0].end,
    b = rows.at(-1)!.end;
  const vals = rows.flatMap((r) => show.flatMap((k) => r.values[k] ?? []));
  const max = Math.max(...vals),
    min = Math.min(...vals);
  const span = Math.max(1, max - min);
  const base = 10 ** Math.floor(Math.log10(span / 5));
  const tick =
    [1, 2, 2.5, 5, 10].map((v) => v * base).find((n) => n >= span / 6) ??
    base * 10;
  const low = Math.max(0, Math.floor((min - span * 0.03) / tick) * tick),
    high = Math.ceil((max + span * 0.03) / tick) * tick;
  const x = (t: number) =>
    a === b ? (left + right) / 2 : left + ((right - left) * (t - a)) / (b - a);
  const y = (v: number) =>
    bottom - ((v - low) * (bottom - top)) / (high - low || 1);
  const lines = Math.min(10, Math.round((high - low) / tick));
  const ticks = Math.min(
    rows.length,
    Math.max(2, Math.floor((right - left) / 84) + 1),
  );
  const index = rows.indexOf(selected);
  const at = (client: number) => {
    const time =
      a +
      ((client - wrapper.current!.getBoundingClientRect().left - left) *
        (b - a)) /
        (right - left);
    onPick(
      rows.reduce((v, r) =>
        Math.abs(r.end - time) < Math.abs(v.end - time) ? r : v,
      ).end,
    );
  };
  return (
    <div className="mplot" ref={wrapper}>
      {vals.length ? (
        <svg
          width="100%"
          height={h}
          role="slider"
          aria-label="Delivery time in UTC"
          tabIndex={0}
          aria-valuemin={0}
          aria-valuemax={rows.length - 1}
          aria-valuenow={index}
          aria-valuetext={label(selected.end)}
          onPointerMove={(e) => {
            if (e.pointerType === "mouse") at(e.clientX);
          }}
          onPointerDown={(e) => at(e.clientX)}
          onKeyDown={(e) => {
            const dest = (
              {
                ArrowLeft: index - 1,
                ArrowRight: index + 1,
                Home: 0,
                End: rows.length - 1,
              } as Record<string, number>
            )[e.key];
            if (dest != null) {
              e.preventDefault();
              onPick(rows[Math.max(0, Math.min(rows.length - 1, dest))].end);
            }
          }}
        >
          {Array.from({ length: lines + 1 }, (_, j) => {
            const v = low + j * tick;
            return (
              <g key={j}>
                <line
                  x1={left}
                  x2={right}
                  y1={y(v)}
                  y2={y(v)}
                  stroke="#284138"
                />
                <text x={left - 9} y={y(v) + 4} textAnchor="end">
                  {value(v)}
                </text>
              </g>
            );
          })}
          {Array.from({ length: ticks }, (_, j) => {
            const time =
              a + Math.round(((b - a) * j) / step / (ticks - 1 || 1)) * step;
            const [day, hr] = label(time).split(", ");
            return (
              <g key={j}>
                <text
                  textAnchor={
                    j === ticks - 1 ? "end" : j === 0 ? "start" : "middle"
                  }
                  x={x(time)}
                  y={bottom + 18}
                >
                  {day}
                  <tspan x={x(time)} dy="15">
                    {hr}
                  </tspan>
                </text>
              </g>
            );
          })}
          {show
            .slice()
            .reverse()
            .map((k) => {
              const points = rows.filter((r) => r.values[k] != null);
              const path = points
                .map(
                  (r, i) =>
                    (i && r.end - points[i - 1].end === step ? "L" : "M") +
                    x(r.end) +
                    "," +
                    y(r.values[k]!),
                )
                .join(" ");
              return (
                <g key={k} stroke={colors[k]} fill={colors[k]}>
                  <path
                    d={path}
                    fill="none"
                    strokeWidth={k === "actual" ? 2.7 : 1.9}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    strokeDasharray={k === "hold" ? "5 5" : undefined}
                  />
                  {points.map((r, i) =>
                    points.length < 12 ||
                    !i ||
                    r.end - points[i - 1].end !== step ||
                    points[i + 1]?.end - r.end !== step ? (
                      <circle
                        key={r.end}
                        cx={x(r.end)}
                        cy={y(r.values[k]!)}
                        r={2.6}
                      />
                    ) : null,
                  )}
                </g>
              );
            })}
          <line
            x1={x(selected.end)}
            x2={x(selected.end)}
            y1={top}
            y2={bottom}
            stroke="#d6e6df"
            opacity={0.82}
          />
          {show.map(
            (k) =>
              selected.values[k] != null && (
                <circle
                  key={k}
                  cx={x(selected.end)}
                  cy={y(selected.values[k]!)}
                  r={4.5}
                  fill={colors[k]}
                  stroke="#050807"
                  strokeWidth={1.5}
                />
              ),
          )}
        </svg>
      ) : (
        <p>No readings for the selected series.</p>
      )}
    </div>
  );
}
function heightFor(w: number) {
  return w > 600 ? 330 : 265;
}
