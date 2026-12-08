import React, { useState } from 'react';
import { Candle, EVTDiagnostics, PaperPosition } from '../quant/types';

interface CandlestickSignalChartProps {
  candles: Candle[];
  evt: EVTDiagnostics;
  activePositions: PaperPosition[];
  visibleCount?: number;
}

export const CandlestickSignalChart: React.FC<CandlestickSignalChartProps> = ({
  candles,
  evt,
  activePositions,
  visibleCount = 84,
}) => {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const sliceStart = Math.max(0, candles.length - visibleCount);
  const displayCandles = candles.slice(sliceStart);

  if (displayCandles.length === 0) {
    return (
      <div className="h-80 flex items-center justify-center border border-slate-800 bg-[#0F1522] text-sm text-slate-400">
        No market kline data available.
      </div>
    );
  }

  // Compute min and max price including active position TP/SL levels
  let minPrice = Infinity;
  let maxPrice = -Infinity;
  for (const c of displayCandles) {
    if (c.low < minPrice) minPrice = c.low;
    if (c.high > maxPrice) maxPrice = c.high;
  }
  for (const pos of activePositions) {
    minPrice = Math.min(minPrice, pos.slPrice, pos.tpPrice, pos.entryPrice);
    maxPrice = Math.max(maxPrice, pos.slPrice, pos.tpPrice, pos.entryPrice);
  }

  const priceSpan = Math.max(maxPrice - minPrice, 1);
  const paddedMin = minPrice - priceSpan * 0.08;
  const paddedMax = maxPrice + priceSpan * 0.08;
  const totalPriceRange = Math.max(paddedMax - paddedMin, 1);

  const width = 920;
  const height = 340;
  const padLeft = 16;
  const padRight = 76;
  const padTop = 18;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const priceToY = (p: number) =>
    padTop + plotH - ((p - paddedMin) / totalPriceRange) * plotH;

  const stepX = plotW / displayCandles.length;
  const bodyWidth = Math.max(2.5, Math.min(8, stepX * 0.64));

  // Identify tail impulse markers (bars where |r_t| > 90th percentile threshold u)
  const upU = evt.upTailFit.thresholdU;
  const downU = evt.downTailFit.thresholdU;

  const activeIdx =
    hoverIndex !== null && hoverIndex < displayCandles.length
      ? hoverIndex
      : displayCandles.length - 1;
  const inspectedCandle = displayCandles[activeIdx];
  const globalIdx = sliceStart + activeIdx;
  const prevClose =
    globalIdx > 0 ? candles[globalIdx - 1].close : inspectedCandle.open;
  const inspectedLogReturn =
    prevClose > 0 ? Math.log(inspectedCandle.close / prevClose) : 0;

  const gridLevels = [0.15, 0.35, 0.55, 0.75, 0.9];

  return (
    <div className="border border-slate-800 bg-[#0F1522] p-4">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-3 mb-3 border-b border-slate-800/80 text-xs font-mono tabular-nums">
        <div className="flex flex-wrap items-center gap-2 text-slate-300">
          <span className="font-semibold text-slate-100">
            BTCUSDT Candlestick & EVT POT Impulse Chart
          </span>
          <span className="text-slate-600">·</span>
          <span>
            O: <strong className="text-slate-100">{inspectedCandle.open.toFixed(2)}</strong>
          </span>
          <span>
            H: <strong className="text-emerald-400">{inspectedCandle.high.toFixed(2)}</strong>
          </span>
          <span>
            L: <strong className="text-rose-400">{inspectedCandle.low.toFixed(2)}</strong>
          </span>
          <span>
            C: <strong className="text-slate-100">{inspectedCandle.close.toFixed(2)}</strong>
          </span>
          <span className="text-slate-600">·</span>
          <span
            className={
              inspectedLogReturn >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }
          >
            r_t: {(inspectedLogReturn * 100).toFixed(3)}%
          </span>
        </div>
        <div className="flex items-center gap-3 text-slate-400">
          <span>
            UP POT u (90%):{' '}
            <strong className="text-emerald-400">
              +{(upU * 100).toFixed(3)}%
            </strong>
          </span>
          <span className="text-slate-600">·</span>
          <span>
            DOWN POT u (90%):{' '}
            <strong className="text-rose-400">
              -{(downU * 100).toFixed(3)}%
            </strong>
          </span>
        </div>
      </div>

      <div className="relative w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto select-none"
          role="img"
          aria-label="BTCUSDT candlestick chart with EVT tail threshold impulses and paper position levels"
          onMouseLeave={() => setHoverIndex(null)}
        >
          {/* Horizontal Price Grid Lines */}
          {gridLevels.map((frac) => {
            const p = paddedMin + totalPriceRange * frac;
            const y = priceToY(p);
            return (
              <g key={frac}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#1E293B"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <text
                  x={width - padRight + 6}
                  y={y + 4}
                  fill="#64748B"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {p.toFixed(0)}
                </text>
              </g>
            );
          })}

          {/* Active Paper Position Entry / TP / SL Overlays */}
          {activePositions.map((pos) => {
            const yEntry = priceToY(pos.entryPrice);
            const yTp = priceToY(pos.tpPrice);
            const ySl = priceToY(pos.slPrice);
            return (
              <g key={pos.id}>
                <line
                  x1={padLeft}
                  y1={yEntry}
                  x2={width - padRight}
                  y2={yEntry}
                  stroke="#38BDF8"
                  strokeWidth={1.2}
                  strokeDasharray="4 2"
                />
                <text
                  x={padLeft + 6}
                  y={yEntry - 4}
                  fill="#38BDF8"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  PAPER {pos.direction} ENTRY {pos.entryPrice.toFixed(1)}
                </text>

                <line
                  x1={padLeft}
                  y1={yTp}
                  x2={width - padRight}
                  y2={yTp}
                  stroke="#10B981"
                  strokeWidth={1.2}
                  strokeDasharray="5 3"
                />
                <text
                  x={padLeft + 6}
                  y={yTp - 4}
                  fill="#10B981"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  TP TARGET {pos.tpPrice.toFixed(1)}
                </text>

                <line
                  x1={padLeft}
                  y1={ySl}
                  x2={width - padRight}
                  y2={ySl}
                  stroke="#F43F5E"
                  strokeWidth={1.2}
                  strokeDasharray="5 3"
                />
                <text
                  x={padLeft + 6}
                  y={ySl + 11}
                  fill="#F43F5E"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  SL STOP {pos.slPrice.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Candlesticks & EVT Tail Exceedance Markers */}
          {displayCandles.map((c, idx) => {
            const xCenter = padLeft + idx * stepX + stepX / 2;
            const yOpen = priceToY(c.open);
            const yClose = priceToY(c.close);
            const yHigh = priceToY(c.high);
            const yLow = priceToY(c.low);
            const isBull = c.close >= c.open;
            const color = isBull ? '#10B981' : '#F43F5E';

            const gIdx = sliceStart + idx;
            const prev = gIdx > 0 ? candles[gIdx - 1].close : c.open;
            const logRet = prev > 0 ? Math.log(c.close / prev) : 0;
            const isUpExceedance = logRet > upU;
            const isDownExceedance = -logRet > downU;

            const topY = Math.min(yOpen, yClose);
            const boxH = Math.max(1.5, Math.abs(yClose - yOpen));

            return (
              <g
                key={c.timestamp}
                onMouseEnter={() => setHoverIndex(idx)}
                className="cursor-crosshair"
              >
                {/* Hover Column Hit Area */}
                <rect
                  x={padLeft + idx * stepX}
                  y={padTop}
                  width={stepX}
                  height={plotH}
                  fill={hoverIndex === idx ? '#1E293B' : 'transparent'}
                  fillOpacity={0.45}
                />
                {/* High-Low Wick */}
                <line
                  x1={xCenter}
                  y1={yHigh}
                  x2={xCenter}
                  y2={yLow}
                  stroke={color}
                  strokeWidth={1.2}
                />
                {/* Open-Close Body */}
                <rect
                  x={xCenter - bodyWidth / 2}
                  y={topY}
                  width={bodyWidth}
                  height={boxH}
                  fill={color}
                />
                {/* EVT POT Exceedance Triangle Marker */}
                {isUpExceedance && (
                  <polygon
                    points={`${xCenter},${yHigh - 9} ${xCenter - 3.5},${yHigh - 3} ${xCenter + 3.5},${yHigh - 3}`}
                    fill="#38BDF8"
                  />
                )}
                {isDownExceedance && (
                  <polygon
                    points={`${xCenter},${yLow + 9} ${xCenter - 3.5},${yLow + 3} ${xCenter + 3.5},${yLow + 3}`}
                    fill="#F59E0B"
                  />
                )}
              </g>
            );
          })}

          {/* Timestamp Axis Labels */}
          {[0, Math.floor(displayCandles.length / 2), displayCandles.length - 1].map(
            (i) => {
              const c = displayCandles[i];
              if (!c) return null;
              const x = padLeft + i * stepX + stepX / 2;
              const label = new Date(c.timestamp).toISOString().slice(11, 16) + ' UTC';
              return (
                <text
                  key={i}
                  x={x}
                  y={height - 8}
                  textAnchor="middle"
                  fill="#64748B"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {label}
                </text>
              );
            }
          )}
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 pt-2 mt-2 border-t border-slate-800/80 text-xs text-slate-400 font-mono">
        <div className="flex items-center gap-4">
          <span>Cyan Top Marker: UP Tail POT Exceedance (r_t &gt; u_up)</span>
          <span>·</span>
          <span>Amber Bottom Marker: DOWN Tail POT Exceedance (-r_t &gt; u_down)</span>
        </div>
        <div>
          Showing last {displayCandles.length} of {candles.length} candles
        </div>
      </div>
    </div>
  );
};
