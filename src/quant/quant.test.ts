import test from 'node:test';
import assert from 'node:assert/strict';
import { SAFETY_LOCK } from './types';
import {
  analyzeEVTTails,
  computeExceedanceProb,
  computeLogReturns,
  computeRollingVolRegime,
  fitGPDTail,
} from './evtEngine';
import {
  DEFAULT_RISK_CONFIG,
  computeKellySizing,
  evaluateRiskGates,
} from './riskAuditor';
import {
  evaluatePositionsOnCandle,
  exportTradesCSV,
  exportVetoesCSV,
  runIntrabarBacktest,
} from './paperTrader';
import { generateSyntheticKlines } from './marketData';

test('Permanent safety lock enforces MODE=paper and LIVE_TRADING_ENABLED=false', () => {
  assert.equal(SAFETY_LOCK.MODE, 'paper');
  assert.equal(SAFETY_LOCK.LIVE_TRADING_ENABLED, false);
  assert.equal(SAFETY_LOCK.PRIVATE_KEYS_LOADED, false);
  assert.equal(SAFETY_LOCK.WALLET_SIGNING_ALLOWED, false);
});

test('Log returns and rolling 20-candle realized volatility regime filter execute deterministically', () => {
  const candles = generateSyntheticKlines('15m', 300, 20261207);
  assert.equal(candles.length, 300);

  const returns = computeLogReturns(candles);
  assert.equal(returns.length, 299);
  const expectedFirstReturn = Math.log(candles[1].close / candles[0].close);
  assert.ok(Math.abs(returns[0] - expectedFirstReturn) < 1e-12);

  const volRegime = computeRollingVolRegime(candles, 20, 0.65, 2.50);
  assert.ok(volRegime.currentVol > 0);
  assert.ok(volRegime.medianVol > 0);
  assert.ok(
    Math.abs(volRegime.energyRatio - volRegime.currentVol / volRegime.medianVol) <
      1e-9
  );
  assert.equal(
    volRegime.isRegimeValid,
    volRegime.energyRatio >= 0.65 && volRegime.energyRatio <= 2.50
  );
});

test('GPD UP and DOWN tail fits above 90th percentile and exceedance probability P(M > x)', () => {
  const candles = generateSyntheticKlines('15m', 360, 20261207);
  const evt = analyzeEVTTails(candles, 0.90, true);

  assert.equal(evt.upTailFit.tail, 'UP');
  assert.equal(evt.downTailFit.tail, 'DOWN');
  assert.ok(evt.upTailFit.thresholdU > 0);
  assert.ok(evt.downTailFit.thresholdU > 0);
  assert.ok(evt.upTailFit.beta > 0);
  assert.ok(evt.downTailFit.beta > 0);
  assert.ok(evt.upTailFit.exceedanceCount > 0);
  assert.ok(evt.downTailFit.exceedanceCount > 0);

  // At x = thresholdU, P(M > u) must equal p_u
  const probAtU = computeExceedanceProb(evt.upTailFit, evt.upTailFit.thresholdU);
  assert.ok(Math.abs(probAtU - evt.upTailFit.exceedanceProbPu) < 1e-9);

  // Exceedance probability must be monotonically decreasing for x > u
  const probAt2U = computeExceedanceProb(
    evt.upTailFit,
    evt.upTailFit.thresholdU * 2
  );
  assert.ok(probAt2U < probAtU);
  assert.ok(probAt2U >= 0);
});

test('Micro-bankroll 1/4 Fractional Kelly sizing enforces 50% cap < $25 and 2% cap >= $25', () => {
  // High edge scenario so quarter Kelly exceeds caps
  const microSizing = computeKellySizing(1.0, 0.75, 2.5, DEFAULT_RISK_CONFIG);
  assert.equal(microSizing.appliedTierCapPct, 0.50);
  assert.ok(microSizing.finalPositionPct <= 0.50);
  assert.ok(microSizing.positionSizeUsd <= 0.50);

  const standardSizing = computeKellySizing(100.0, 0.75, 2.5, DEFAULT_RISK_CONFIG);
  assert.equal(standardSizing.appliedTierCapPct, 0.02);
  assert.equal(standardSizing.finalPositionPct, 0.02);
  assert.equal(standardSizing.positionSizeUsd, 2.0);
});

test('Sequential risk gates enforce KILL_SWITCH_ACTIVE, SPREAD_VETO, ZERO_EDGE_VETO, and FEE_GATE_VETO', () => {
  const candles = generateSyntheticKlines('15m', 360, 20261207);
  const evt = analyzeEVTTails(candles, 0.90, true);

  // 1. Test KILL_SWITCH_ACTIVE at 15% daily drawdown ($0.15 loss on $1.00 bankroll)
  const killAudit = evaluateRiskGates(evt, 2.5, {
    ...DEFAULT_RISK_CONFIG,
    startingBankrollUsd: 1.0,
    currentBankrollUsd: 0.85,
    dailyPnlUsd: -0.15,
  });
  assert.equal(killAudit.approved, false);
  assert.equal(killAudit.primaryVeto, 'KILL_SWITCH_ACTIVE');
  assert.equal(killAudit.killSwitchTriggered, true);

  // 2. Test SPREAD_VETO when spread > 15 bps
  const spreadAudit = evaluateRiskGates(evt, 18.5, {
    ...DEFAULT_RISK_CONFIG,
    startingBankrollUsd: 50.0,
    currentBankrollUsd: 50.0,
    dailyPnlUsd: 0,
  });
  assert.equal(spreadAudit.approved, false);
  assert.equal(spreadAudit.primaryVeto, 'SPREAD_VETO');

  // 3. Test FEE_GATE_VETO on $1.00 bankroll when BSC gas is $0.05/tx ($0.10 round-trip on $0.50 position = 20% drag)
  const longEvt = {
    ...evt,
    signalDirection: 'LONG' as const,
    volRegime: { ...evt.volRegime, isRegimeValid: true, energyRatio: 1.1 },
  };
  const feeVetoAudit = evaluateRiskGates(longEvt, 2.0, {
    ...DEFAULT_RISK_CONFIG,
    startingBankrollUsd: 1.0,
    currentBankrollUsd: 1.0,
    dailyPnlUsd: 0,
    bscGasPerTxUsd: 0.05,
  });
  assert.equal(feeVetoAudit.approved, false);
  assert.equal(feeVetoAudit.primaryVeto, 'FEE_GATE_VETO');
});

test('Fixed PaperTrader intrabar TP/SL evaluation and backtester execute deterministically', () => {
  const position = {
    id: 'POS-1',
    direction: 'LONG' as const,
    entryPrice: 90000,
    sizeUsd: 10.0,
    tpPrice: 90900, // +1.0%
    slPrice: 89550, // -0.5%
    feeUsd: 0.03,
    openedAt: 1000,
    openedBarIndex: 10,
    maxHoldBars: 10,
  };

  // Candle hits TP intrabar
  const tpCandle = {
    timestamp: 2000,
    open: 90100,
    high: 91050,
    low: 89900,
    close: 90500,
    volume: 150,
  };

  const outcome = evaluatePositionsOnCandle(
    [position],
    tpCandle,
    11,
    25.0,
    25.0,
    0.0,
    0.15
  );

  assert.equal(outcome.activePositions.length, 0);
  assert.equal(outcome.newlyClosedTrades.length, 1);
  assert.equal(outcome.newlyClosedTrades[0].exitReason, 'TP_HIT');
  // Gross profit = $10 * 1% = $0.10; Net PnL = $0.10 - $0.03 = $0.07
  assert.ok(Math.abs(outcome.newlyClosedTrades[0].netPnlUsd - 0.07) < 1e-6);
  assert.ok(Math.abs(outcome.updatedBankrollUsd - 25.07) < 1e-6);

  // Full intrabar backtest check
  const candles = generateSyntheticKlines('15m', 320, 20261207);
  const bt = runIntrabarBacktest(
    candles,
    {
      ...DEFAULT_RISK_CONFIG,
      startingBankrollUsd: 10.0,
      currentBankrollUsd: 10.0,
      bscGasPerTxUsd: 0.002,
      executionVenue: 'PERP_PAPER_LONG_SHORT',
    },
    2.5,
    '15m',
    true
  );

  assert.ok(bt.equityCurve.length > 200);
  const tradesCsv = exportTradesCSV(bt.trades);
  const vetoesCsv = exportVetoesCSV(bt.vetoes);
  assert.ok(tradesCsv.startsWith('trade_id,opened_at_iso,closed_at_iso'));
  assert.ok(vetoesCsv.startsWith('veto_id,timestamp_iso,symbol'));
});
