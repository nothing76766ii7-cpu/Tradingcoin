import React, { useState } from 'react';
import {
  exportTradesCSV,
  exportVetoesCSV,
  generateFixedPythonPatch,
} from '../quant/paperTrader';
import { ClosedPaperTrade, RiskConfig, VetoRecord } from '../quant/types';

interface AuditLogTabProps {
  sessionTrades: ClosedPaperTrade[];
  backtestTrades: ClosedPaperTrade[];
  sessionVetoes: VetoRecord[];
  backtestVetoes: VetoRecord[];
  config: RiskConfig;
}

export const AuditLogTab: React.FC<AuditLogTabProps> = ({
  sessionTrades,
  backtestTrades,
  sessionVetoes,
  backtestVetoes,
  config,
}) => {
  const [activeSubView, setActiveSubView] = useState<
    'TRADES_CSV' | 'VETOES_CSV' | 'PYTHON_PATCH'
  >('TRADES_CSV');
  const [searchFilter, setSearchFilter] = useState('');
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);

  const combinedTrades = [...sessionTrades, ...backtestTrades];
  const combinedVetoes = [...sessionVetoes, ...backtestVetoes];

  const filteredTrades = combinedTrades.filter((t) => {
    if (!searchFilter.trim()) return true;
    const q = searchFilter.toLowerCase();
    return (
      t.id.toLowerCase().includes(q) ||
      t.direction.toLowerCase().includes(q) ||
      t.exitReason.toLowerCase().includes(q)
    );
  });

  const filteredVetoes = combinedVetoes.filter((v) => {
    if (!searchFilter.trim()) return true;
    const q = searchFilter.toLowerCase();
    return (
      v.vetoCode.toLowerCase().includes(q) ||
      v.reason.toLowerCase().includes(q) ||
      v.signalDirection.toLowerCase().includes(q)
    );
  });

  const triggerDownload = (filename: string, content: string, mime = 'text/csv') => {
    const blob = new Blob([content], { type: `${mime};charset=utf-8;` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopyText = async (label: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedNotice(`${label} copied to clipboard`);
      setTimeout(() => setCopiedNotice(null), 2500);
    } catch {
      setCopiedNotice(`Ready for download`);
      setTimeout(() => setCopiedNotice(null), 2500);
    }
  };

  const tradesCsvText = exportTradesCSV(combinedTrades);
  const vetoesCsvText = exportVetoesCSV(combinedVetoes);
  const pythonPatchText = generateFixedPythonPatch(config);

  return (
    <div className="space-y-6">
      <div className="border border-slate-800 bg-[#0F1522] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-4 border-b border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveSubView('TRADES_CSV')}
              className={`px-3 py-1.5 text-xs font-mono border transition-colors whitespace-nowrap shrink-0 ${
                activeSubView === 'TRADES_CSV'
                  ? 'bg-sky-500/15 border-sky-500 text-sky-300 font-semibold'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              trades.csv ({combinedTrades.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubView('VETOES_CSV')}
              className={`px-3 py-1.5 text-xs font-mono border transition-colors whitespace-nowrap shrink-0 ${
                activeSubView === 'VETOES_CSV'
                  ? 'bg-sky-500/15 border-sky-500 text-sky-300 font-semibold'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              vetoes.csv ({combinedVetoes.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubView('PYTHON_PATCH')}
              className={`px-3 py-1.5 text-xs font-mono border transition-colors whitespace-nowrap shrink-0 ${
                activeSubView === 'PYTHON_PATCH'
                  ? 'bg-sky-500/15 border-sky-500 text-sky-300 font-semibold'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              Python Bot Patch Exporter (.py)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {copiedNotice && (
              <span className="text-xs font-mono text-emerald-400 mr-2">
                {copiedNotice}
              </span>
            )}
            <button
              type="button"
              onClick={() => triggerDownload('trades.csv', tradesCsvText)}
              className="px-3 py-1.5 text-xs font-mono bg-[#0B0F17] border border-slate-700 text-slate-200 hover:border-sky-500 transition-colors whitespace-nowrap shrink-0"
            >
              Download trades.csv
            </button>
            <button
              type="button"
              onClick={() => triggerDownload('vetoes.csv', vetoesCsvText)}
              className="px-3 py-1.5 text-xs font-mono bg-[#0B0F17] border border-slate-700 text-slate-200 hover:border-sky-500 transition-colors whitespace-nowrap shrink-0"
            >
              Download vetoes.csv
            </button>
            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  'antigem_fixed_paper_trader.py',
                  pythonPatchText,
                  'text/x-python'
                )
              }
              className="px-3 py-1.5 text-xs font-mono bg-sky-600 text-white hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0"
            >
              Download Python Patch
            </button>
          </div>
        </div>

        {activeSubView !== 'PYTHON_PATCH' && (
          <div className="mb-4 flex items-center justify-between gap-4">
            <label htmlFor="audit-search-input" className="sr-only">
              Filter audit log entries
            </label>
            <input
              id="audit-search-input"
              type="text"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Filter by ID, direction, exit reason, or veto code..."
              className="w-full max-w-md px-3 py-1.5 text-xs font-mono bg-[#0B0F17] border border-slate-800 text-slate-200 focus:outline-none focus:border-sky-500"
            />
            <span className="text-xs font-mono text-slate-400">
              Session persisted in localStorage
            </span>
          </div>
        )}

        {activeSubView === 'TRADES_CSV' && (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse font-mono tabular-nums text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 px-2.5">Trade ID</th>
                    <th className="py-2 px-2.5">Closed At (UTC)</th>
                    <th className="py-2 px-2.5">Direction</th>
                    <th className="py-2 px-2.5 text-right">Entry</th>
                    <th className="py-2 px-2.5 text-right">Exit</th>
                    <th className="py-2 px-2.5 text-right">Size ($)</th>
                    <th className="py-2 px-2.5 text-right">Gross PnL</th>
                    <th className="py-2 px-2.5 text-right">Fee ($)</th>
                    <th className="py-2 px-2.5 text-right">Net Realized PnL</th>
                    <th className="py-2 px-2.5">Exit Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredTrades.length === 0 ? (
                    <tr>
                      <td
                        colSpan={10}
                        className="py-8 text-center text-slate-400"
                      >
                        No realized trades recorded matching filter. Execute a paper trade in Live Terminal or run a low-gas/higher-bankroll scenario in Intrabar Backtest.
                      </td>
                    </tr>
                  ) : (
                    filteredTrades.slice(0, 40).map((t) => (
                      <tr key={t.id} className="hover:bg-slate-800/30">
                        <td className="py-2 px-2.5 text-slate-300">{t.id}</td>
                        <td className="py-2 px-2.5 text-slate-400">
                          {new Date(t.closedAt).toISOString().slice(0, 19)}
                        </td>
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
                          {t.entryPrice.toFixed(2)}
                        </td>
                        <td className="py-2 px-2.5 text-right text-slate-200">
                          {t.exitPrice.toFixed(2)}
                        </td>
                        <td className="py-2 px-2.5 text-right text-slate-200">
                          ${t.sizeUsd.toFixed(4)}
                        </td>
                        <td className="py-2 px-2.5 text-right text-slate-300">
                          ${t.grossPnlUsd.toFixed(5)}
                        </td>
                        <td className="py-2 px-2.5 text-right text-amber-400">
                          -${t.feeUsd.toFixed(5)}
                        </td>
                        <td
                          className={`py-2 px-2.5 text-right font-semibold ${
                            t.netPnlUsd >= 0
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {t.netPnlUsd >= 0 ? '+' : ''}${t.netPnlUsd.toFixed(5)}
                        </td>
                        <td className="py-2 px-2.5 text-sky-300">
                          {t.exitReason}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeSubView === 'VETOES_CSV' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-mono tabular-nums text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 px-2.5">Veto ID</th>
                  <th className="py-2 px-2.5">Timestamp (UTC)</th>
                  <th className="py-2 px-2.5">Signal</th>
                  <th className="py-2 px-2.5">Veto Gate</th>
                  <th className="py-2 px-2.5 text-right">Price</th>
                  <th className="py-2 px-2.5 text-right">Spread</th>
                  <th className="py-2 px-2.5 text-right">Vol Energy</th>
                  <th className="py-2 px-2.5 text-right">Exp Gross</th>
                  <th className="py-2 px-2.5 text-right">Fee Floor</th>
                  <th className="py-2 px-2.5">Audit Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredVetoes.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-slate-400">
                      No risk vetoes matching current filter.
                    </td>
                  </tr>
                ) : (
                  filteredVetoes.slice(0, 45).map((v) => (
                    <tr key={v.id} className="hover:bg-slate-800/30">
                      <td className="py-2 px-2.5 text-slate-300">{v.id}</td>
                      <td className="py-2 px-2.5 text-slate-400">
                        {new Date(v.timestamp).toISOString().slice(0, 19)}
                      </td>
                      <td className="py-2 px-2.5 text-slate-200">
                        {v.signalDirection}
                      </td>
                      <td className="py-2 px-2.5 font-semibold text-amber-400">
                        {v.vetoCode}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-200">
                        {v.price.toFixed(2)}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-300">
                        {v.spreadBps.toFixed(2)} bps
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-300">
                        {v.energyRatio.toFixed(2)}x
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-300">
                        ${v.expectedGrossUsd.toFixed(5)}
                      </td>
                      <td className="py-2 px-2.5 text-right text-amber-400">
                        ${v.requiredFloorUsd.toFixed(5)}
                      </td>
                      <td className="py-2 px-2.5 text-slate-400 max-w-md truncate">
                        {v.reason}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeSubView === 'PYTHON_PATCH' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs text-slate-300 font-mono">
                Drop-in Python module fixing position tracking, intrabar TP/SL evaluation, round-trip fee deduction, and 15% daily kill-switch.
              </div>
              <button
                type="button"
                onClick={() =>
                  handleCopyText('Python patch', pythonPatchText)
                }
                className="px-3 py-1.5 text-xs font-mono bg-[#0B0F17] border border-slate-700 text-sky-300 hover:border-sky-500 transition-colors whitespace-nowrap shrink-0"
              >
                Copy Python Code
              </button>
            </div>
            <pre className="p-4 bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
              <code>{pythonPatchText}</code>
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
