import React, { useState } from 'react';
import { computeExceedanceProb } from '../quant/evtEngine';
import { EVTDiagnostics } from '../quant/types';

interface EvtDiagnosticsTabProps {
  evt: EVTDiagnostics;
  useEmpiricalCalibration: boolean;
  onToggleCalibrationMode: (useEmpirical: boolean) => void;
}

export const EvtDiagnosticsTab: React.FC<EvtDiagnosticsTabProps> = ({
  evt,
  useEmpiricalCalibration,
  onToggleCalibrationMode,
}) => {
  const [probeReturnPct, setProbeReturnPct] = useState<number>(
    Number((evt.targetMovePct * 100).toFixed(2))
  );

  const probeX = probeReturnPct / 100;
  const upProbAtProbe = computeExceedanceProb(evt.upTailFit, probeX);
  const downProbAtProbe = computeExceedanceProb(evt.downTailFit, probeX);

  // SVG Geometry for Exceedance Probability Curve
  const chartW = 540;
  const chartH = 230;
  const padL = 44;
  const padR = 20;
  const padT = 16;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const curve = evt.exceedanceCurve;
  const maxX = Math.max(...curve.map((c) => c.xPct), 1.5);
  const maxY = Math.max(...curve.map((c) => Math.max(c.upProb, c.downProb)), 0.25);

  const xToPx = (xPct: number) => padL + (xPct / maxX) * plotW;
  const yToPx = (prob: number) =>
    padT + plotH - (Math.min(prob, maxY) / maxY) * plotH;

  const upPoints = curve
    .map((pt) => `${xToPx(pt.xPct).toFixed(1)},${yToPx(pt.upProb).toFixed(1)}`)
    .join(' ');
  const downPoints = curve
    .map((pt) => `${xToPx(pt.xPct).toFixed(1)},${yToPx(pt.downProb).toFixed(1)}`)
    .join(' ');

  // Rolling Vol Regime Chart Geometry
  const volSeries = evt.volRegime.rollingSeries.slice(-100);
  const maxRatio = Math.max(
    3.0,
    ...volSeries.map((v) => v.energyRatio)
  );
  const volX = (i: number) =>
    padL + (i / Math.max(1, volSeries.length - 1)) * plotW;
  const volY = (ratio: number) =>
    padT + plotH - (Math.min(ratio, maxRatio) / maxRatio) * plotH;
  const volPolyline = volSeries
    .map((v, i) => `${volX(i).toFixed(1)},${volY(v.energyRatio).toFixed(1)}`)
    .join(' ');

  return (
    <div className="space-y-6">
      {/* Row 1: Separate UP (Pump) and DOWN (Dump) POT GPD Tail Parameter Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {[
          {
            title: 'UP Tail GPD Fit (Pump Exceedances > 90th Percentile)',
            fit: evt.upTailFit,
            accentText: 'text-emerald-400',
          },
          {
            title: 'DOWN Tail GPD Fit (Dump Exceedances > 90th Percentile)',
            fit: evt.downTailFit,
            accentText: 'text-rose-400',
          },
        ].map(({ title, fit, accentText }) => (
          <div
            key={fit.tail}
            className="border border-slate-800 bg-[#0F1522] p-5"
          >
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-800">
              <h2 className="text-sm font-semibold text-slate-100">{title}</h2>
              <span className={`text-xs font-mono ${accentText}`}>
                TAIL: {fit.tail} · POT q=0.90
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono tabular-nums">
              <div>
                <div className="text-xs text-slate-400">Shape (xi)</div>
                <div className={`text-base font-semibold mt-0.5 ${accentText}`}>
                  {fit.xi.toFixed(4)}
                </div>
                <div className="text-[11px] text-slate-500">
                  {fit.xi > 0 ? 'Heavy Frechet tail' : 'Thin Weibull tail'}
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400">Scale (beta)</div>
                <div className="text-base font-semibold text-slate-100 mt-0.5">
                  {(fit.beta * 100).toFixed(4)}%
                </div>
                <div className="text-[11px] text-slate-500">
                  raw: {fit.beta.toFixed(6)}
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400">Threshold (u)</div>
                <div className="text-base font-semibold text-slate-100 mt-0.5">
                  {(fit.thresholdU * 100).toFixed(4)}%
                </div>
                <div className="text-[11px] text-slate-500">
                  90th pct cutoff
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400">Base Prob (p_u)</div>
                <div className="text-base font-semibold text-slate-100 mt-0.5">
                  {(fit.exceedanceProbPu * 100).toFixed(2)}%
                </div>
                <div className="text-[11px] text-slate-500">
                  k={fit.exceedanceCount} / N={fit.totalObservations}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 pt-4 mt-4 border-t border-slate-800/80 font-mono tabular-nums text-xs">
              <div>
                <span className="text-slate-400">Mean Excess E[X-u|X&gt;u]: </span>
                <strong className="text-slate-200">
                  {(fit.meanExcess * 100).toFixed(4)}%
                </strong>
              </div>
              <div>
                <span className="text-slate-400">99% Tail VaR: </span>
                <strong className="text-slate-200">
                  {(fit.var99 * 100).toFixed(3)}%
                </strong>
              </div>
              <div>
                <span className="text-slate-400">99% Expected Shortfall: </span>
                <strong className="text-slate-200">
                  {(fit.es99 * 100).toFixed(3)}%
                </strong>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Row 2: Interactive GPD Exceedance Probability Curve & Rolling 20-Candle Vol Regime Meter */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Exceedance Probability Curve P(M > x) */}
        <div className="border border-slate-800 bg-[#0F1522] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                GPD Exceedance Probability Curve P(M &gt; x)
              </h3>
              <p className="text-xs text-slate-400 font-mono mt-0.5">
                P(M &gt; x) = p_u * [1 + xi * (x - u) / beta]^(-1/xi)
              </p>
            </div>
            <div className="text-xs font-mono text-slate-300">
              Asymmetry:{' '}
              <strong className="text-sky-400">
                {evt.tailAsymmetryRatio.toFixed(3)}x
              </strong>
            </div>
          </div>

          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="w-full h-auto"
            role="img"
            aria-label="Generalized Pareto Distribution Exceedance Probability Curves for UP and DOWN tails"
          >
            {[0.25, 0.5, 0.75, 1.0].map((f) => {
              const val = maxY * f;
              const y = yToPx(val);
              return (
                <g key={f}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={chartW - padR}
                    y2={y}
                    stroke="#1E293B"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padL - 6}
                    y={y + 3}
                    textAnchor="end"
                    fill="#64748B"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {(val * 100).toFixed(1)}%
                  </text>
                </g>
              );
            })}

            {/* UP Tail Polyline */}
            <polyline
              fill="none"
              stroke="#10B981"
              strokeWidth="2"
              points={upPoints}
            />
            {/* DOWN Tail Polyline */}
            <polyline
              fill="none"
              stroke="#F43F5E"
              strokeWidth="2"
              points={downPoints}
            />

            {/* Interactive Probe Vertical Line */}
            {probeReturnPct <= maxX && (
              <line
                x1={xToPx(probeReturnPct)}
                y1={padT}
                x2={xToPx(probeReturnPct)}
                y2={chartH - padB}
                stroke="#38BDF8"
                strokeWidth="1.2"
                strokeDasharray="4 2"
              />
            )}

            <text
              x={chartW / 2}
              y={chartH - 6}
              textAnchor="middle"
              fill="#64748B"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              Return Magnitude Threshold x (%)
            </text>
          </svg>

          {/* Interactive Threshold x Slider */}
          <div className="pt-3 mt-3 border-t border-slate-800/80 space-y-2">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <label htmlFor="evt-probe-slider" className="text-slate-300">
                Probe Return Magnitude x: <strong>{probeReturnPct.toFixed(2)}%</strong>
              </label>
              <div className="flex items-center gap-3">
                <span className="text-emerald-400">
                  P(UP &gt; x): {(upProbAtProbe * 100).toFixed(3)}%
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-rose-400">
                  P(DOWN &gt; x): {(downProbAtProbe * 100).toFixed(3)}%
                </span>
              </div>
            </div>
            <input
              id="evt-probe-slider"
              type="range"
              min="0.15"
              max="2.50"
              step="0.05"
              value={probeReturnPct}
              onChange={(e) => setProbeReturnPct(parseFloat(e.target.value))}
              className="w-full accent-sky-400 cursor-pointer"
            />
          </div>
        </div>

        {/* Rolling 20-Candle Realized Volatility Regime Filter ("Energy Matching") */}
        <div className="border border-slate-800 bg-[#0F1522] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Rolling 20-Candle Realized Volatility Regime Filter
              </h3>
              <p className="text-xs text-slate-400 font-mono mt-0.5">
                Energy Ratio = current_vol / median(rolling_vols) in [0.65, 2.50]
              </p>
            </div>
            <div
              className={`text-xs font-mono font-semibold ${
                evt.volRegime.isRegimeValid
                  ? 'text-emerald-400'
                  : 'text-amber-400'
              }`}
            >
              {evt.volRegime.isRegimeValid ? 'REGIME_VALID' : 'REGIME_VETO'} (
              {evt.volRegime.energyRatio.toFixed(2)}x)
            </div>
          </div>

          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="w-full h-auto"
            role="img"
            aria-label="Rolling 20-candle realized volatility energy ratio timeline"
          >
            {/* Upper bound 2.50x and lower bound 0.65x lines */}
            <line
              x1={padL}
              y1={volY(2.5)}
              x2={chartW - padR}
              y2={volY(2.5)}
              stroke="#F59E0B"
              strokeDasharray="4 3"
              strokeWidth="1.2"
            />
            <text
              x={padL - 6}
              y={volY(2.5) + 3}
              textAnchor="end"
              fill="#F59E0B"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              2.50x
            </text>

            <line
              x1={padL}
              y1={volY(1.0)}
              x2={chartW - padR}
              y2={volY(1.0)}
              stroke="#334155"
              strokeDasharray="2 2"
              strokeWidth="1"
            />
            <text
              x={padL - 6}
              y={volY(1.0) + 3}
              textAnchor="end"
              fill="#64748B"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              1.00x
            </text>

            <line
              x1={padL}
              y1={volY(0.65)}
              x2={chartW - padR}
              y2={volY(0.65)}
              stroke="#F59E0B"
              strokeDasharray="4 3"
              strokeWidth="1.2"
            />
            <text
              x={padL - 6}
              y={volY(0.65) + 3}
              textAnchor="end"
              fill="#F59E0B"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              0.65x
            </text>

            <polyline
              fill="none"
              stroke="#38BDF8"
              strokeWidth="2"
              points={volPolyline}
            />
          </svg>

          <div className="grid grid-cols-3 gap-4 pt-3 mt-3 border-t border-slate-800/80 font-mono tabular-nums text-xs">
            <div>
              <span className="text-slate-400">Current 20-Bar Vol: </span>
              <strong className="text-slate-100">
                {(evt.volRegime.currentVol * 100).toFixed(3)}%
              </strong>
            </div>
            <div>
              <span className="text-slate-400">Median 20-Bar Vol: </span>
              <strong className="text-slate-100">
                {(evt.volRegime.medianVol * 100).toFixed(3)}%
              </strong>
            </div>
            <div>
              <span className="text-slate-400">Allowed Energy Band: </span>
              <strong className="text-slate-100">[0.65x, 2.50x]</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Walk-Forward Empirical Calibration vs Baseline Heuristic Comparison */}
      <div className="border border-slate-800 bg-[#0F1522] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 mb-4 border-b border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Empirical Walk-Forward Calibration vs Baseline Heuristic
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Compares rolling intrabar POT impulse resolution ({evt.calibration.sampleTradesCount} historical impulse samples) against static baseline assumptions.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleCalibrationMode(true)}
              className={`px-3 py-1.5 text-xs font-mono transition-colors border whitespace-nowrap shrink-0 ${
                useEmpiricalCalibration
                  ? 'bg-sky-500/15 border-sky-500 text-sky-300 font-semibold'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              Use Walk-Forward Empirical
            </button>
            <button
              type="button"
              onClick={() => onToggleCalibrationMode(false)}
              className={`px-3 py-1.5 text-xs font-mono transition-colors border whitespace-nowrap shrink-0 ${
                !useEmpiricalCalibration
                  ? 'bg-sky-500/15 border-sky-500 text-sky-300 font-semibold'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              Use Baseline Heuristic
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse font-mono tabular-nums text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 px-3">Parameter Model</th>
                <th className="py-2.5 px-3 text-right">Win Probability (p)</th>
                <th className="py-2.5 px-3 text-right">Payoff Ratio (b = W/L)</th>
                <th className="py-2.5 px-3 text-right">Full Kelly f* = p - (1-p)/b</th>
                <th className="py-2.5 px-3 text-right">1/4 Fractional Kelly</th>
                <th className="py-2.5 px-3 text-right">Expected Value per $1 Risked</th>
                <th className="py-2.5 px-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {(() => {
                const empP = evt.calibration.empiricalWinProb;
                const empB = evt.calibration.empiricalPayoffRatio;
                const empFullK = empP - (1 - empP) / empB;
                const empQuarterK = Math.max(0, empFullK * 0.25);
                const empEv = empP * empB - (1 - empP);

                const baseP = evt.calibration.baselineWinProb;
                const baseB = evt.calibration.baselinePayoffRatio;
                const baseFullK = baseP - (1 - baseP) / baseB;
                const baseQuarterK = Math.max(0, baseFullK * 0.25);
                const baseEv = baseP * baseB - (1 - baseP);

                return (
                  <>
                    <tr className={useEmpiricalCalibration ? 'bg-slate-800/30' : ''}>
                      <td className="py-2.5 px-3 font-semibold text-slate-100">
                        Empirical Walk-Forward ({evt.calibration.sampleTradesCount} samples)
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-200">
                        {(empP * 100).toFixed(2)}%
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-200">
                        {empB.toFixed(3)}x
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right ${
                          empFullK > 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {(empFullK * 100).toFixed(2)}%
                      </td>
                      <td className="py-2.5 px-3 text-right text-sky-400">
                        {(empQuarterK * 100).toFixed(2)}%
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right ${
                          empEv > 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {empEv >= 0 ? '+' : ''}
                        {empEv.toFixed(3)}R
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {useEmpiricalCalibration ? (
                          <span className="text-sky-400 font-semibold">ACTIVE</span>
                        ) : (
                          <span className="text-slate-500">STANDBY</span>
                        )}
                      </td>
                    </tr>
                    <tr className={!useEmpiricalCalibration ? 'bg-slate-800/30' : ''}>
                      <td className="py-2.5 px-3 font-semibold text-slate-100">
                        Static Baseline Heuristic
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-200">
                        {(baseP * 100).toFixed(2)}%
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-200">
                        {baseB.toFixed(3)}x
                      </td>
                      <td className="py-2.5 px-3 text-right text-emerald-400">
                        {(baseFullK * 100).toFixed(2)}%
                      </td>
                      <td className="py-2.5 px-3 text-right text-sky-400">
                        {(baseQuarterK * 100).toFixed(2)}%
                      </td>
                      <td className="py-2.5 px-3 text-right text-emerald-400">
                        +{baseEv.toFixed(3)}R
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {!useEmpiricalCalibration ? (
                          <span className="text-sky-400 font-semibold">ACTIVE</span>
                        ) : (
                          <span className="text-slate-500">STANDBY</span>
                        )}
                      </td>
                    </tr>
                  </>
                );
              })()}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
