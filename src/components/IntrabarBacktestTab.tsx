import React from 'react';
import { BacktestResult, ExecutionVenue, RiskConfig } from '../quant/types';

interface IntrabarBacktestTabProps {
  backtest: BacktestResult;
  config: RiskConfig;
  onUpdateConfig: (patch: Partial<RiskConfig>) => void;
  onApplyPreset: (bankroll: number, gasUsd: number, venue: ExecutionVenue) => void;
}

export const IntrabarBacktestTab: React.FC<IntrabarBacktestTabProps> = ({
  backtest,
  config,
  onUpdateConfig,
  onApplyPreset,
}) => {
  const { metrics, equityCurve, trades } = backtest;

  const chartW = 900;
  const chartH = 250;
  const padL = 56;
  const padR = 24;
  const padT = 18;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const allEquities = equityCurve.flatMap((p) => [
    p.equityUsd,
    p.baselineEquityUsd,
  ]);
  const minEq =
    allEquities.length > 0
      ? Math.min(...allEquities) * 0.985
      : config.startingBankrollUsd * 0.8;
  const maxEq =
    allEquities.length > 0
      ? Math.max(...allEquities) * 1.015
      : config.startingBankrollUsd * 1.2;
  const eqRange = Math.max(maxEq - minEq, 1e-6);

  const xToPx = (idx: number) =>
    padL + (idx / Math.max(1, equityCurve.length - 1)) * plotW;
  const eqToY = (eq: number) =>
    padT + plotH - ((eq - minEq) / eqRange) * plotH;

  const strategyLine = equityCurve
    .map((pt, idx) => `${xToPx(idx).toFixed(1)},${eqToY(pt.equityUsd).toFixed(1)}`)
    .join(' ');
  const baselineLine = equityCurve
    .map(
      (pt, idx) =>
        `${xToPx(idx).toFixed(1)},${eqToY(pt.baselineEquityUsd).toFixed(1)}`
    )
    .join(' ');

  // Drawdown chart geometry
  const ddH = 140;
  const ddPlotH = ddH - padT - padB;
  const maxDdBound = Math.max(20, metrics.maxDrawdownPct * 1.15);
  const ddToY = (ddPct: number) =>
    padT + (Math.min(ddPct, maxDdBound) / maxDdBound) * ddPlotH;
  const ddLine = equityCurve
    .map((pt, idx) => `${xToPx(idx).toFixed(1)},${ddToY(pt.drawdownPct).toFixed(1)}`)
    .join(' ');

  return (
    <div className="space-y-6">
      {/* Configuration & Scenario Presets Bar */}
      <div className="border border-slate-800 bg-[#0F1522] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-4 border-b border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Walk-Forward Intrabar Backtester (High/Low TP & SL Resolution)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Simulates sequential risk gates, 1/4 Fractional Kelly tiered sizing, round-trip BSC + DEX fees, and intrabar High/Low excursions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onApplyPreset(1.0, 0.01, 'SPOT_DEX_LONG_ONLY')
              }
              className={`px-3 py-1.5 text-xs font-mono border transition-colors whitespace-nowrap shrink-0 ${
                config.startingBankrollUsd === 1.0 &&
                config.bscGasPerTxUsd === 0.01
                  ? 'bg-sky-500/15 border-sky-500 text-sky-300 font-semibold'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              $1.00 BEP-20 Default (Gas Veto Demo)
            </button>
            <button
              type="button"
              onClick={() =>
                onApplyPreset(1.0, 0.0005, 'SPOT_DEX_LONG_ONLY')
              }
              className={`px-3 py-1.5 text-xs font-mono border transition-colors whitespace-nowrap shrink-0 ${
                config.startingBankrollUsd === 1.0 &&
                config.bscGasPerTxUsd === 0.0005
                  ? 'bg-sky-500/15 border-sky-500 text-sky-300 font-semibold'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              $1.00 Zero-Gas Promo ($0.0005/tx)
            </button>
            <button
              type="button"
              onClick={() =>
                onApplyPreset(20.0, 0.005, 'PERP_PAPER_LONG_SHORT')
              }
              className={`px-3 py-1.5 text-xs font-mono border transition-colors whitespace-nowrap shrink-0 ${
                config.startingBankrollUsd === 20.0
                  ? 'bg-sky-500/15 border-sky-500 text-sky-300 font-semibold'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              $20.00 Micro Tier (50% Cap Active)
            </button>
            <button
              type="button"
              onClick={() =>
                onApplyPreset(250.0, 0.01, 'PERP_PAPER_LONG_SHORT')
              }
              className={`px-3 py-1.5 text-xs font-mono border transition-colors whitespace-nowrap shrink-0 ${
                config.startingBankrollUsd === 250.0
                  ? 'bg-sky-500/15 border-sky-500 text-sky-300 font-semibold'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              $250.00 Standard Tier (2% Cap Active)
            </button>
          </div>
        </div>

        {/* Metrics Summary Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-4 font-mono tabular-nums">
          <div>
            <div className="text-xs text-slate-400">Start Bankroll</div>
            <div className="text-sm font-semibold text-slate-100 mt-0.5">
              ${metrics.initialBankrollUsd.toFixed(2)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Final Equity</div>
            <div className="text-sm font-semibold text-slate-100 mt-0.5">
              ${metrics.finalBankrollUsd.toFixed(4)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Net Return</div>
            <div
              className={`text-sm font-semibold mt-0.5 ${
                metrics.netProfitUsd >= 0
                  ? 'text-emerald-400'
                  : 'text-rose-400'
              }`}
            >
              {metrics.totalReturnPct >= 0 ? '+' : ''}
              {metrics.totalReturnPct.toFixed(2)}%
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Max Drawdown</div>
            <div
              className={`text-sm font-semibold mt-0.5 ${
                metrics.maxDrawdownPct >= 15
                  ? 'text-rose-400'
                  : 'text-amber-400'
              }`}
            >
              {metrics.maxDrawdownPct.toFixed(2)}%
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Win Rate</div>
            <div className="text-sm font-semibold text-slate-100 mt-0.5">
              {metrics.winRatePct.toFixed(1)}% ({metrics.totalTrades} trades)
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Profit Factor</div>
            <div className="text-sm font-semibold text-slate-100 mt-0.5">
              {metrics.profitFactor.toFixed(2)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Sharpe Ratio</div>
            <div className="text-sm font-semibold text-sky-400 mt-0.5">
              {metrics.sharpeRatio.toFixed(2)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Total Vetoes</div>
            <div className="text-sm font-semibold text-amber-400 mt-0.5">
              {metrics.totalVetoes} blocked
            </div>
          </div>
        </div>
      </div>

      {/* Equity Curve & Drawdown SVG Charts */}
      <div className="border border-slate-800 bg-[#0F1522] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
          <div className="text-sm font-semibold text-slate-100">
            Intrabar Strategy Equity Curve vs BTC Benchmark & Drawdown Profile
          </div>
          <div className="flex items-center gap-4 text-xs font-mono">
            <span className="text-sky-400">Cyan Line: EVT Paper Equity ($)</span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-400">
              Dashed Slate: BTC Buy &amp; Hold Normalized ($)
            </span>
          </div>
        </div>

        {/* Equity Curve SVG */}
        <svg
          viewBox={`0 0 ${chartW} ${chartH}`}
          className="w-full h-auto"
          role="img"
          aria-label="Backtest Equity Curve comparing EVT Strategy against Benchmark"
        >
          {[0.1, 0.35, 0.6, 0.85].map((f) => {
            const val = minEq + eqRange * f;
            const y = eqToY(val);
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
                  x={padL - 8}
                  y={y + 3}
                  textAnchor="end"
                  fill="#64748B"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  ${val.toFixed(2)}
                </text>
              </g>
            );
          })}

          {equityCurve.length > 1 && (
            <>
              <polyline
                fill="none"
                stroke="#475569"
                strokeWidth="1.4"
                strokeDasharray="4 3"
                points={baselineLine}
              />
              <polyline
                fill="none"
                stroke="#38BDF8"
                strokeWidth="2.2"
                points={strategyLine}
              />
            </>
          )}
        </svg>

        {/* Underwater Drawdown SVG */}
        <div className="pt-3 border-t border-slate-800/80">
          <div className="flex items-center justify-between text-xs font-mono text-slate-400 mb-2">
            <span>Underwater Drawdown (%)</span>
            <span className="text-rose-400">
              15.0% Daily Kill-Switch Threshold
            </span>
          </div>
          <svg
            viewBox={`0 0 ${chartW} ${ddH}`}
            className="w-full h-auto"
            role="img"
            aria-label="Backtest Underwater Drawdown Percentage Chart"
          >
            <line
              x1={padL}
              y1={ddToY(0)}
              x2={chartW - padR}
              y2={ddToY(0)}
              stroke="#1E293B"
            />
            <line
              x1={padL}
              y1={ddToY(15)}
              x2={chartW - padR}
              y2={ddToY(15)}
              stroke="#F43F5E"
              strokeDasharray="4 3"
              strokeWidth="1.2"
            />
            <text
              x={padL - 8}
              y={ddToY(15) + 3}
              textAnchor="end"
              fill="#F43F5E"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              -15.0%
            </text>
            {equityCurve.length > 1 && (
              <polyline
                fill="none"
                stroke="#F59E0B"
                strokeWidth="1.8"
                points={ddLine}
              />
            )}
          </svg>
        </div>

        {/* Exit & Veto Breakdown Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-800/80 text-xs font-mono tabular-nums">
          <div className="flex flex-wrap items-center gap-3 text-slate-300">
            <span className="text-slate-400">Intrabar Exits:</span>
            <span className="text-emerald-400">TP_HIT: {metrics.tpHits}</span>
            <span className="text-slate-600">·</span>
            <span className="text-rose-400">SL_HIT: {metrics.slHits}</span>
            <span className="text-slate-600">·</span>
            <span className="text-sky-400">TIME_STOP: {metrics.timeStops}</span>
            <span className="text-slate-600">·</span>
            <span>Fees Paid: ${metrics.totalFeesPaidUsd.toFixed(4)}</span>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3 text-slate-300">
            <span className="text-slate-400">Veto Counts:</span>
            {Object.entries(metrics.vetoBreakdown).length === 0 ? (
              <span className="text-slate-500">None</span>
            ) : (
              Object.entries(metrics.vetoBreakdown).map(([code, count], idx) => (
                <React.Fragment key={code}>
                  {idx > 0 && <span className="text-slate-600">·</span>}
                  <span className="text-amber-400">
                    {code}: {count}
                  </span>
                </React.Fragment>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Backtest Closed Trades Table */}
      <div className="border border-slate-800 bg-[#0F1522] p-5">
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-800">
          <h3 className="text-sm font-semibold text-slate-100">
            Walk-Forward Intrabar Trade Ledger ({trades.length} Closed Trades)
          </h3>
          <span className="text-xs font-mono text-slate-400">
            Intrabar High/Low TP &amp; SL Evaluation
          </span>
        </div>

        {trades.length === 0 ? (
          <div className="py-8 text-center text-xs font-mono text-slate-400 space-y-2">
            <div>
              Zero trades executed under current micro-bankroll fee configuration (${config.startingBankrollUsd.toFixed(2)} bankroll, ${config.bscGasPerTxUsd.toFixed(4)} BSC gas/tx).
            </div>
            <div className="text-amber-400">
              FEE_GATE_VETO or SPOT_SHORT_VETO blocked all candidate entries because round-trip gas drag exceeds expected tail profit on a $0.50 micro position. Select &ldquo;$1.00 Zero-Gas Promo&rdquo; or &ldquo;$20.00 Micro Tier&rdquo; above to inspect executed intrabar trades.
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-mono tabular-nums text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 px-2.5">ID</th>
                  <th className="py-2 px-2.5">Dir</th>
                  <th className="py-2 px-2.5 text-right">Size ($)</th>
                  <th className="py-2 px-2.5 text-right">Entry</th>
                  <th className="py-2 px-2.5 text-right">Exit</th>
                  <th className="py-2 px-2.5 text-right">Gross PnL</th>
                  <th className="py-2 px-2.5 text-right">RT Fee</th>
                  <th className="py-2 px-2.5 text-right">Net PnL</th>
                  <th className="py-2 px-2.5">Exit Reason</th>
                  <th className="py-2 px-2.5 text-right">Bars</th>
                  <th className="py-2 px-2.5 text-right">Bankroll After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {trades.slice(0, 25).map((t) => (
                  <tr key={t.id} className="hover:bg-slate-800/30">
                    <td className="py-2 px-2.5 text-slate-300">{t.id}</td>
                    <td
                      className={`py-2 px-2.5 font-semibold ${
                        t.direction === 'LONG'
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {t.direction}
                    </td>
                    <td className="py-2 px-2.5 text-right text-slate-200">
                      ${t.sizeUsd.toFixed(4)}
                    </td>
                    <td className="py-2 px-2.5 text-right text-slate-200">
                      {t.entryPrice.toFixed(2)}
                    </td>
                    <td className="py-2 px-2.5 text-right text-slate-200">
                      {t.exitPrice.toFixed(2)}
                    </td>
                    <td className="py-2 px-2.5 text-right text-slate-300">
                      {t.grossPnlUsd >= 0 ? '+' : ''}$
                      {t.grossPnlUsd.toFixed(5)}
                    </td>
                    <td className="py-2 px-2.5 text-right text-amber-400">
                      -${t.feeUsd.toFixed(5)}
                    </td>
                    <td
                      className={`py-2 px-2.5 text-right font-semibold ${
                        t.netPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {t.netPnlUsd >= 0 ? '+' : ''}${t.netPnlUsd.toFixed(5)} (
                      {t.returnPct >= 0 ? '+' : ''}
                      {t.returnPct.toFixed(2)}%)
                    </td>
                    <td className="py-2 px-2.5 text-sky-300">{t.exitReason}</td>
                    <td className="py-2 px-2.5 text-right text-slate-400">
                      {t.barsHeld}
                    </td>
                    <td className="py-2 px-2.5 text-right text-slate-100">
                      ${t.bankrollAfterUsd.toFixed(4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
