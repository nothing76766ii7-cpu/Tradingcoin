import { analyzeEVTTails } from './evtEngine';
import { computeKellySizing, evaluateRiskGates } from './riskAuditor';
import {
  BacktestMetrics,
  BacktestPoint,
  BacktestResult,
  Candle,
  ClosedPaperTrade,
  ExitReason,
  PaperPosition,
  RiskConfig,
  Timeframe,
  VetoRecord,
} from './types';

export interface PaperStepOutcome {
  activePositions: PaperPosition[];
  newlyClosedTrades: ClosedPaperTrade[];
  updatedBankrollUsd: number;
  updatedDailyPnlUsd: number;
  killSwitchTriggered: boolean;
}

/**
 * Evaluates active paper positions against a new candle's intrabar High and Low.
 * Computes net realized PnL after round-trip fees, updates bankroll_usd and daily_pnl_usd,
 * and triggers KILL_SWITCH_ACTIVE when daily drawdown >= 15%.
 */
export function evaluatePositionsOnCandle(
  activePositions: PaperPosition[],
  candle: Candle,
  currentBarIndex: number,
  startingBankrollUsd: number,
  currentBankrollUsd: number,
  currentDailyPnlUsd: number,
  maxDailyDrawdownPct = 0.15
): PaperStepOutcome {
  const remainingPositions: PaperPosition[] = [];
  const newlyClosedTrades: ClosedPaperTrade[] = [];
  let bankrollUsd = currentBankrollUsd;
  let dailyPnlUsd = currentDailyPnlUsd;

  for (const pos of activePositions) {
    const barsHeld = Math.max(1, currentBarIndex - pos.openedBarIndex);
    let exitReason: ExitReason | null = null;
    let exitPrice = candle.close;

    if (pos.direction === 'LONG') {
      const hitSl = candle.low <= pos.slPrice;
      const hitTp = candle.high >= pos.tpPrice;

      if (hitSl && hitTp) {
        // Conservative intrabar resolution: check proximity to open, default to SL on tie
        const distToSl = Math.abs(candle.open - pos.slPrice);
        const distToTp = Math.abs(pos.tpPrice - candle.open);
        if (distToTp < distToSl) {
          exitReason = 'TP_HIT';
          exitPrice = pos.tpPrice;
        } else {
          exitReason = 'SL_HIT';
          exitPrice = pos.slPrice;
        }
      } else if (hitSl) {
        exitReason = 'SL_HIT';
        exitPrice = pos.slPrice;
      } else if (hitTp) {
        exitReason = 'TP_HIT';
        exitPrice = pos.tpPrice;
      } else if (barsHeld >= pos.maxHoldBars) {
        exitReason = 'TIME_STOP';
        exitPrice = candle.close;
      }
    } else {
      // SHORT position
      const hitSl = candle.high >= pos.slPrice;
      const hitTp = candle.low <= pos.tpPrice;

      if (hitSl && hitTp) {
        const distToSl = Math.abs(pos.slPrice - candle.open);
        const distToTp = Math.abs(candle.open - pos.tpPrice);
        if (distToTp < distToSl) {
          exitReason = 'TP_HIT';
          exitPrice = pos.tpPrice;
        } else {
          exitReason = 'SL_HIT';
          exitPrice = pos.slPrice;
        }
      } else if (hitSl) {
        exitReason = 'SL_HIT';
        exitPrice = pos.slPrice;
      } else if (hitTp) {
        exitReason = 'TP_HIT';
        exitPrice = pos.tpPrice;
      } else if (barsHeld >= pos.maxHoldBars) {
        exitReason = 'TIME_STOP';
        exitPrice = candle.close;
      }
    }

    if (exitReason !== null) {
      const priceChangeFraction =
        pos.direction === 'LONG'
          ? (exitPrice - pos.entryPrice) / pos.entryPrice
          : (pos.entryPrice - exitPrice) / pos.entryPrice;

      const grossPnlUsd = pos.sizeUsd * priceChangeFraction;
      const netPnlUsd = grossPnlUsd - pos.feeUsd;
      const returnPct = (netPnlUsd / Math.max(pos.sizeUsd, 1e-6)) * 100;

      bankrollUsd = Math.max(0, bankrollUsd + netPnlUsd);
      dailyPnlUsd += netPnlUsd;

      newlyClosedTrades.push({
        id: pos.id,
        direction: pos.direction,
        entryPrice: pos.entryPrice,
        exitPrice,
        sizeUsd: pos.sizeUsd,
        tpPrice: pos.tpPrice,
        slPrice: pos.slPrice,
        grossPnlUsd,
        feeUsd: pos.feeUsd,
        netPnlUsd,
        returnPct,
        exitReason,
        openedAt: pos.openedAt,
        closedAt: candle.timestamp,
        barsHeld,
        bankrollAfterUsd: bankrollUsd,
      });
    } else {
      remainingPositions.push(pos);
    }
  }

  const dailyDrawdownPct =
    Math.max(0, -dailyPnlUsd) / Math.max(startingBankrollUsd, 0.01);
  const killSwitchTriggered =
    dailyDrawdownPct >= maxDailyDrawdownPct - 1e-9 ||
    bankrollUsd <= startingBankrollUsd * (1 - maxDailyDrawdownPct) + 1e-9;

  // If Kill Switch tripped while positions remain open, flatten immediately at candle close
  if (killSwitchTriggered && remainingPositions.length > 0) {
    for (const pos of remainingPositions) {
      const barsHeld = Math.max(1, currentBarIndex - pos.openedBarIndex);
      const exitPrice = candle.close;
      const priceChangeFraction =
        pos.direction === 'LONG'
          ? (exitPrice - pos.entryPrice) / pos.entryPrice
          : (pos.entryPrice - exitPrice) / pos.entryPrice;
      const grossPnlUsd = pos.sizeUsd * priceChangeFraction;
      const netPnlUsd = grossPnlUsd - pos.feeUsd;
      const returnPct = (netPnlUsd / Math.max(pos.sizeUsd, 1e-6)) * 100;

      bankrollUsd = Math.max(0, bankrollUsd + netPnlUsd);
      dailyPnlUsd += netPnlUsd;

      newlyClosedTrades.push({
        id: pos.id,
        direction: pos.direction,
        entryPrice: pos.entryPrice,
        exitPrice,
        sizeUsd: pos.sizeUsd,
        tpPrice: pos.tpPrice,
        slPrice: pos.slPrice,
        grossPnlUsd,
        feeUsd: pos.feeUsd,
        netPnlUsd,
        returnPct,
        exitReason: 'KILL_SWITCH_FLATTEN',
        openedAt: pos.openedAt,
        closedAt: candle.timestamp,
        barsHeld,
        bankrollAfterUsd: bankrollUsd,
      });
    }
    remainingPositions.length = 0;
  }

  return {
    activePositions: remainingPositions,
    newlyClosedTrades,
    updatedBankrollUsd: bankrollUsd,
    updatedDailyPnlUsd: dailyPnlUsd,
    killSwitchTriggered,
  };
}

/**
 * Deterministic walk-forward Intrabar Backtester across historical candles.
 */
export function runIntrabarBacktest(
  candles: Candle[],
  baseConfig: RiskConfig,
  spreadBps: number,
  timeframe: Timeframe = '15m',
  useEmpiricalCalibration = true
): BacktestResult {
  const lookback = 60;
  const initialBankroll = Math.max(baseConfig.startingBankrollUsd, 0.01);
  let bankrollUsd = initialBankroll;
  let baselineBankrollUsd = initialBankroll;
  let dailyPnlUsd = 0;
  let peakEquityUsd = initialBankroll;
  let maxDrawdownPct = 0;

  let activePositions: PaperPosition[] = [];
  const trades: ClosedPaperTrade[] = [];
  const vetoes: VetoRecord[] = [];
  const equityCurve: BacktestPoint[] = [];
  const vetoBreakdown: Record<string, number> = {};
  let killSwitchTriggeredAtBar: number | null = null;

  if (candles.length <= lookback) {
    return {
      metrics: {
        initialBankrollUsd: initialBankroll,
        finalBankrollUsd: initialBankroll,
        netProfitUsd: 0,
        totalReturnPct: 0,
        maxDrawdownPct: 0,
        winRatePct: 0,
        profitFactor: 0,
        sharpeRatio: 0,
        totalTrades: 0,
        tpHits: 0,
        slHits: 0,
        timeStops: 0,
        totalFeesPaidUsd: 0,
        totalVetoes: 0,
        vetoBreakdown: {},
        killSwitchTriggeredAtBar: null,
      },
      equityCurve: [],
      trades: [],
      vetoes: [],
    };
  }

  const startPrice = candles[lookback].close;

  for (let i = lookback; i < candles.length; i++) {
    const bar = candles[i];

    // 1. Evaluate open paper positions on current bar's High/Low
    const stepOutcome = evaluatePositionsOnCandle(
      activePositions,
      bar,
      i,
      initialBankroll,
      bankrollUsd,
      dailyPnlUsd,
      baseConfig.maxDailyDrawdownPct
    );
    activePositions = stepOutcome.activePositions;
    bankrollUsd = stepOutcome.updatedBankrollUsd;
    dailyPnlUsd = stepOutcome.updatedDailyPnlUsd;

    if (stepOutcome.newlyClosedTrades.length > 0) {
      trades.push(...stepOutcome.newlyClosedTrades);
    }

    if (
      stepOutcome.killSwitchTriggered &&
      killSwitchTriggeredAtBar === null
    ) {
      killSwitchTriggeredAtBar = i;
    }

    // Track peak equity and drawdown
    if (bankrollUsd > peakEquityUsd) {
      peakEquityUsd = bankrollUsd;
    }
    const ddPct =
      peakEquityUsd > 0
        ? ((peakEquityUsd - bankrollUsd) / peakEquityUsd) * 100
        : 0;
    if (ddPct > maxDrawdownPct) {
      maxDrawdownPct = ddPct;
    }

    // Buy-and-hold reference equity
    baselineBankrollUsd = initialBankroll * (bar.close / startPrice);

    equityCurve.push({
      timestamp: bar.timestamp,
      barIndex: i,
      price: bar.close,
      equityUsd: bankrollUsd,
      baselineEquityUsd: baselineBankrollUsd,
      drawdownPct: ddPct,
    });

    // 2. If no position is open, evaluate EVT signal and Risk Gates on rolling window
    if (activePositions.length === 0) {
      const windowCandles = candles.slice(Math.max(0, i - 120), i + 1);
      const evt = analyzeEVTTails(
        windowCandles,
        0.90,
        useEmpiricalCalibration
      );

      // Only attempt entry when latest bar shows an impulse or strong tail asymmetry
      const lastReturn =
        evt.logReturns[evt.logReturns.length - 1] ?? 0;
      const isImpulseBar =
        Math.abs(lastReturn) >=
        Math.min(evt.upTailFit.thresholdU, evt.downTailFit.thresholdU) * 0.65;

      if (!isImpulseBar) {
        continue;
      }

      const dynamicConfig: RiskConfig = {
        ...baseConfig,
        startingBankrollUsd: initialBankroll,
        currentBankrollUsd: bankrollUsd,
        dailyPnlUsd,
      };

      const audit = evaluateRiskGates(evt, spreadBps, dynamicConfig);

      if (audit.approved && evt.signalDirection !== 'NEUTRAL') {
        const entryPrice = bar.close;
        const tpPrice =
          evt.signalDirection === 'LONG'
            ? entryPrice * (1 + evt.targetMovePct)
            : entryPrice * (1 - evt.targetMovePct);
        const slPrice =
          evt.signalDirection === 'LONG'
            ? entryPrice * (1 - evt.stopMovePct)
            : entryPrice * (1 + evt.stopMovePct);

        activePositions.push({
          id: `BT-${i}-${bar.timestamp}`,
          direction: evt.signalDirection,
          entryPrice,
          sizeUsd: audit.positionSizeUsd,
          tpPrice,
          slPrice,
          feeUsd: audit.totalRoundTripFeeUsd,
          openedAt: bar.timestamp,
          openedBarIndex: i,
          maxHoldBars: baseConfig.maxHoldBars,
        });
      } else if (audit.primaryVeto !== 'PASS') {
        vetoBreakdown[audit.primaryVeto] =
          (vetoBreakdown[audit.primaryVeto] ?? 0) + 1;
        vetoes.push({
          id: `VETO-${i}-${bar.timestamp}`,
          timestamp: bar.timestamp,
          symbol: 'BTCUSDT',
          timeframe,
          signalDirection: evt.signalDirection,
          vetoCode: audit.primaryVeto,
          reason: audit.vetoReason,
          price: bar.close,
          spreadBps,
          energyRatio: evt.volRegime.energyRatio,
          positionSizeUsd: audit.positionSizeUsd,
          expectedGrossUsd: audit.expectedGrossProfitUsd,
          requiredFloorUsd: audit.requiredGrossFloorUsd,
        });
      }
    }
  }

  // Compute summary metrics
  const totalTrades = trades.length;
  const winningTrades = trades.filter((t) => t.netPnlUsd > 0);
  const losingTrades = trades.filter((t) => t.netPnlUsd <= 0);
  const winRatePct =
    totalTrades > 0 ? (winningTrades.length / totalTrades) * 100 : 0;

  const grossWins = winningTrades.reduce((acc, t) => acc + t.netPnlUsd, 0);
  const grossLosses = Math.abs(
    losingTrades.reduce((acc, t) => acc + t.netPnlUsd, 0)
  );
  const profitFactor =
    grossLosses > 1e-9
      ? grossWins / grossLosses
      : grossWins > 0
        ? 9.99
        : 0;

  const tradeReturns = trades.map((t) => t.returnPct / 100);
  let sharpeRatio = 0;
  if (tradeReturns.length >= 2) {
    const meanRet =
      tradeReturns.reduce((a, b) => a + b, 0) / tradeReturns.length;
    const variance =
      tradeReturns.reduce((a, b) => a + (b - meanRet) * (b - meanRet), 0) /
      (tradeReturns.length - 1);
    const std = Math.sqrt(Math.max(variance, 1e-12));
    sharpeRatio = (meanRet / std) * Math.sqrt(tradeReturns.length);
  }

  const tpHits = trades.filter((t) => t.exitReason === 'TP_HIT').length;
  const slHits = trades.filter((t) => t.exitReason === 'SL_HIT').length;
  const timeStops = trades.filter((t) => t.exitReason === 'TIME_STOP').length;
  const totalFeesPaidUsd = trades.reduce((acc, t) => acc + t.feeUsd, 0);
  const netProfitUsd = bankrollUsd - initialBankroll;
  const totalReturnPct = (netProfitUsd / initialBankroll) * 100;

  const metrics: BacktestMetrics = {
    initialBankrollUsd: initialBankroll,
    finalBankrollUsd: bankrollUsd,
    netProfitUsd,
    totalReturnPct,
    maxDrawdownPct,
    winRatePct,
    profitFactor,
    sharpeRatio,
    totalTrades,
    tpHits,
    slHits,
    timeStops,
    totalFeesPaidUsd,
    totalVetoes: vetoes.length,
    vetoBreakdown,
    killSwitchTriggeredAtBar,
  };

  return {
    metrics,
    equityCurve,
    trades,
    vetoes,
  };
}

export function exportTradesCSV(trades: ClosedPaperTrade[]): string {
  const headers = [
    'trade_id',
    'opened_at_iso',
    'closed_at_iso',
    'direction',
    'entry_price',
    'exit_price',
    'size_usd',
    'tp_price',
    'sl_price',
    'gross_pnl_usd',
    'fee_usd',
    'net_pnl_usd',
    'return_pct',
    'exit_reason',
    'bars_held',
    'bankroll_after_usd',
  ];
  const rows = trades.map((t) =>
    [
      t.id,
      new Date(t.openedAt).toISOString(),
      new Date(t.closedAt).toISOString(),
      t.direction,
      t.entryPrice.toFixed(2),
      t.exitPrice.toFixed(2),
      t.sizeUsd.toFixed(4),
      t.tpPrice.toFixed(2),
      t.slPrice.toFixed(2),
      t.grossPnlUsd.toFixed(6),
      t.feeUsd.toFixed(6),
      t.netPnlUsd.toFixed(6),
      t.returnPct.toFixed(4),
      t.exitReason,
      t.barsHeld.toString(),
      t.bankrollAfterUsd.toFixed(4),
    ].join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}

export function exportVetoesCSV(vetoes: VetoRecord[]): string {
  const headers = [
    'veto_id',
    'timestamp_iso',
    'symbol',
    'timeframe',
    'signal_direction',
    'veto_code',
    'price',
    'spread_bps',
    'vol_energy_ratio',
    'position_size_usd',
    'expected_gross_usd',
    'required_floor_usd',
    'reason',
  ];
  const rows = vetoes.map((v) =>
    [
      v.id,
      new Date(v.timestamp).toISOString(),
      v.symbol,
      v.timeframe,
      v.signalDirection,
      v.vetoCode,
      v.price.toFixed(2),
      v.spreadBps.toFixed(2),
      v.energyRatio.toFixed(4),
      v.positionSizeUsd.toFixed(4),
      v.expectedGrossUsd.toFixed(6),
      v.requiredFloorUsd.toFixed(6),
      `"${v.reason.replace(/"/g, '""')}"`,
    ].join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}

export function generateFixedPythonPatch(config: RiskConfig): string {
  return `# ==============================================================================
# AntiGem EVT Quant Bot (1 USDT BEP-20 Edition) — FIXED PaperTrader & Backtester
# Hard Safety Lock: MODE = "paper" | LIVE_TRADING_ENABLED = False
# ==============================================================================
from dataclasses import dataclass, field
from typing import List, Literal, Optional
import csv
import math
import time

MODE: Literal["paper"] = "paper"
LIVE_TRADING_ENABLED: bool = False  # Permanent safety lock: never submit live orders


@dataclass
class PaperPosition:
    id: str
    direction: Literal["LONG", "SHORT"]
    entry_price: float
    size_usd: float
    tp_price: float
    sl_price: float
    fee_usd: float
    opened_at: int
    opened_bar_index: int
    max_hold_bars: int = ${config.maxHoldBars}


@dataclass
class ClosedTrade:
    id: str
    direction: str
    entry_price: float
    exit_price: float
    size_usd: float
    tp_price: float
    sl_price: float
    gross_pnl_usd: float
    fee_usd: float
    net_pnl_usd: float
    exit_reason: str
    opened_at: int
    closed_at: int
    bankroll_after_usd: float


class FixedPaperTrader:
    """
    Upgraded PaperTrader that tracks open positions, checks intrabar high/low
    for TP/SL hits (and time-stop exits), deducts round-trip BSC + DEX fees,
    updates bankroll_usd and daily_pnl_usd, and enforces the 15% daily kill-switch.
    """
    def __init__(
        self,
        starting_bankroll_usd: float = ${config.startingBankrollUsd.toFixed(2)},
        max_daily_dd_pct: float = ${config.maxDailyDrawdownPct.toFixed(2)},
        bsc_gas_usd: float = ${config.bscGasPerTxUsd.toFixed(4)},
        dex_fee_bps: float = ${config.dexFeeBps.toFixed(1)},
        slippage_bps: float = ${config.slippageBps.toFixed(1)},
        min_net_edge_usd: float = ${config.minNetEdgeUsd.toFixed(4)},
        spot_long_only: bool = ${config.executionVenue === 'SPOT_DEX_LONG_ONLY' ? 'True' : 'False'},
    ):
        assert MODE == "paper" and not LIVE_TRADING_ENABLED, "Safety lock violation"
        self.starting_bankroll_usd = starting_bankroll_usd
        self.bankroll_usd = starting_bankroll_usd
        self.daily_pnl_usd = 0.0
        self.max_daily_dd_pct = max_daily_dd_pct
        self.bsc_gas_usd = bsc_gas_usd
        self.dex_fee_bps = dex_fee_bps
        self.slippage_bps = slippage_bps
        self.min_net_edge_usd = min_net_edge_usd
        self.spot_long_only = spot_long_only
        self.kill_switch_active = False
        self.active_positions: List[PaperPosition] = []
        self.closed_trades: List[ClosedTrade] = []

    def compute_round_trip_fee(self, size_usd: float) -> float:
        gas_rt = 2.0 * self.bsc_gas_usd
        dex_rt = 2.0 * size_usd * (self.dex_fee_bps / 10_000.0)
        slip = size_usd * (self.slippage_bps / 10_000.0)
        return gas_rt + dex_rt + slip

    def step_candle(self, bar_index: int, timestamp: int, open_p: float, high_p: float, low_p: float, close_p: float) -> List[ClosedTrade]:
        remaining: List[PaperPosition] = []
        newly_closed: List[ClosedTrade] = []

        for pos in self.active_positions:
            bars_held = max(1, bar_index - pos.opened_bar_index)
            exit_reason: Optional[str] = None
            exit_price: float = close_p

            if pos.direction == "LONG":
                hit_sl = low_p <= pos.sl_price
                hit_tp = high_p >= pos.tp_price
                if hit_sl:
                    exit_reason, exit_price = "SL_HIT", pos.sl_price
                elif hit_tp:
                    exit_reason, exit_price = "TP_HIT", pos.tp_price
                elif bars_held >= pos.max_hold_bars:
                    exit_reason, exit_price = "TIME_STOP", close_p
            else:
                hit_sl = high_p >= pos.sl_price
                hit_tp = low_p <= pos.tp_price
                if hit_sl:
                    exit_reason, exit_price = "SL_HIT", pos.sl_price
                elif hit_tp:
                    exit_reason, exit_price = "TP_HIT", pos.tp_price
                elif bars_held >= pos.max_hold_bars:
                    exit_reason, exit_price = "TIME_STOP", close_p

            if exit_reason is not None:
                move_pct = (
                    (exit_price - pos.entry_price) / pos.entry_price
                    if pos.direction == "LONG"
                    else (pos.entry_price - exit_price) / pos.entry_price
                )
                gross_pnl = pos.size_usd * move_pct
                net_pnl = gross_pnl - pos.fee_usd
                self.bankroll_usd = max(0.0, self.bankroll_usd + net_pnl)
                self.daily_pnl_usd += net_pnl

                trade = ClosedTrade(
                    id=pos.id,
                    direction=pos.direction,
                    entry_price=pos.entry_price,
                    exit_price=exit_price,
                    size_usd=pos.size_usd,
                    tp_price=pos.tp_price,
                    sl_price=pos.sl_price,
                    gross_pnl_usd=gross_pnl,
                    fee_usd=pos.fee_usd,
                    net_pnl_usd=net_pnl,
                    exit_reason=exit_reason,
                    opened_at=pos.opened_at,
                    closed_at=timestamp,
                    bankroll_after_usd=self.bankroll_usd,
                )
                self.closed_trades.append(trade)
                newly_closed.append(trade)
            else:
                remaining.append(pos)

        self.active_positions = remaining
        dd_pct = max(0.0, -self.daily_pnl_usd) / max(self.starting_bankroll_usd, 0.01)
        if dd_pct >= self.max_daily_dd_pct:
            self.kill_switch_active = True
        return newly_closed
`;
}
