import {
  EVTDiagnostics,
  RiskAuditResult,
  RiskConfig,
  RiskGateCode,
  RiskGateStep,
} from './types';

export const DEFAULT_RISK_CONFIG: RiskConfig = {
  startingBankrollUsd: 1.0,
  currentBankrollUsd: 1.0,
  dailyPnlUsd: 0.0,
  maxDailyDrawdownPct: 0.15, // 15% = $0.15 on $1.00
  kellyFractionMultiplier: 0.25, // 1/4 Fractional Kelly
  microBankrollThresholdUsd: 25.0,
  microCapPct: 0.50, // 50% cap when < $25
  standardCapPct: 0.02, // 2% cap when >= $25
  maxSpreadBps: 15.0, // 15 bps max spread
  bscGasPerTxUsd: 0.01, // $0.01 BSC gas per leg ($0.02 round-trip)
  dexFeeBps: 5.0, // 5 bps (0.05% PancakeSwap V3 fee tier)
  slippageBps: 5.0, // 5 bps estimated slippage
  minNetEdgeUsd: 0.001, // $0.001 min net edge
  executionVenue: 'SPOT_DEX_LONG_ONLY',
  maxHoldBars: 10,
};

/**
 * Computes Full Kelly and 1/4 Fractional Kelly with tiered position cap:
 * - 50% max allocation when bankroll < $25
 * - 2% max allocation when bankroll >= $25
 */
export function computeKellySizing(
  bankrollUsd: number,
  winProb: number,
  payoffRatio: number,
  config: Pick<
    RiskConfig,
    | 'kellyFractionMultiplier'
    | 'microBankrollThresholdUsd'
    | 'microCapPct'
    | 'standardCapPct'
  > = DEFAULT_RISK_CONFIG
) {
  const b = Math.max(payoffRatio, 1e-6);
  const p = Math.max(0, Math.min(1, winProb));
  const q = 1 - p;

  const fullKellyPct = p - q / b;
  const quarterKellyPct = Math.max(0, fullKellyPct * config.kellyFractionMultiplier);
  const appliedTierCapPct =
    bankrollUsd < config.microBankrollThresholdUsd
      ? config.microCapPct
      : config.standardCapPct;

  const finalPositionPct =
    quarterKellyPct > 0 ? Math.min(quarterKellyPct, appliedTierCapPct) : 0;
  const positionSizeUsd = Math.max(0, bankrollUsd * finalPositionPct);

  return {
    fullKellyPct,
    quarterKellyPct,
    appliedTierCapPct,
    finalPositionPct,
    positionSizeUsd,
  };
}

/**
 * Evaluates all sequential risk gates deterministically:
 * 1. KILL_SWITCH_ACTIVE (15% daily drawdown = -$0.15 on $1.00)
 * 2. SPREAD_VETO (> 15 bps)
 * 3. SPOT_SHORT_VETO / ZERO_EDGE_VETO (vol regime outside [0.65, 2.50], spot short on PancakeSwap V3, or Kelly <= 0)
 * 4. FEE_GATE_VETO (expected gross profit > 2*BSC_gas + 2*DEX_fee + slippage + min_net_edge)
 */
export function evaluateRiskGates(
  evt: EVTDiagnostics,
  spreadBps: number,
  config: RiskConfig
): RiskAuditResult {
  const startingBankroll = Math.max(config.startingBankrollUsd, 0.01);
  const dailyDrawdownUsd = Math.max(0, -config.dailyPnlUsd);
  const dailyDrawdownPct = dailyDrawdownUsd / startingBankroll;
  const killSwitchTriggered =
    dailyDrawdownPct >= config.maxDailyDrawdownPct - 1e-9 ||
    config.currentBankrollUsd <= startingBankroll * (1 - config.maxDailyDrawdownPct) + 1e-9;

  const kelly = computeKellySizing(
    config.currentBankrollUsd,
    evt.calibration.activeWinProb,
    evt.calibration.activePayoffRatio,
    config
  );

  // Even if Kelly is 0, compute notional for fee-gate diagnostic display using tier cap fallback
  const referenceSizeUsd =
    kelly.positionSizeUsd > 0
      ? kelly.positionSizeUsd
      : config.currentBankrollUsd * kelly.appliedTierCapPct;

  const roundTripGasUsd = 2 * config.bscGasPerTxUsd;
  const roundTripDexFeeUsd =
    2 * referenceSizeUsd * (config.dexFeeBps / 10000);
  const slippageUsd = referenceSizeUsd * (config.slippageBps / 10000);
  const totalRoundTripFeeUsd =
    roundTripGasUsd + roundTripDexFeeUsd + slippageUsd;
  const requiredGrossFloorUsd = totalRoundTripFeeUsd + config.minNetEdgeUsd;

  // Expected gross profit on target tail move weighted by calibrated edge
  const expectedMovePct = evt.targetMovePct;
  const expectedGrossProfitUsd = referenceSizeUsd * expectedMovePct;
  const expectedNetProfitUsd = expectedGrossProfitUsd - totalRoundTripFeeUsd;
  const feeDragPctOfPosition =
    referenceSizeUsd > 0 ? (totalRoundTripFeeUsd / referenceSizeUsd) * 100 : 0;
  const breakevenMovePct =
    referenceSizeUsd > 0
      ? (requiredGrossFloorUsd / referenceSizeUsd) * 100
      : 0;

  const gates: RiskGateStep[] = [];

  // Gate 1: KILL_SWITCH_ACTIVE
  const gate1Passed = !killSwitchTriggered;
  gates.push({
    gate: 'KILL_SWITCH_ACTIVE',
    label: 'Daily Drawdown Kill-Switch (15%)',
    passed: gate1Passed,
    measuredValue: `${(dailyDrawdownPct * 100).toFixed(2)}% ($${dailyDrawdownUsd.toFixed(4)})`,
    thresholdValue: `< ${(config.maxDailyDrawdownPct * 100).toFixed(1)}% ($${(startingBankroll * config.maxDailyDrawdownPct).toFixed(4)})`,
    reason: gate1Passed
      ? 'Daily drawdown within safety envelope'
      : `KILL_SWITCH_ACTIVE: Daily loss $${dailyDrawdownUsd.toFixed(4)} breached ${(config.maxDailyDrawdownPct * 100).toFixed(1)}% limit`,
  });

  // Gate 2: SPREAD_VETO
  const gate2Passed = spreadBps <= config.maxSpreadBps;
  gates.push({
    gate: 'SPREAD_VETO',
    label: 'Orderbook Bid-Ask Spread Gate',
    passed: gate2Passed,
    measuredValue: `${spreadBps.toFixed(2)} bps`,
    thresholdValue: `<= ${config.maxSpreadBps.toFixed(2)} bps`,
    reason: gate2Passed
      ? 'Spread inside micro-execution threshold'
      : `SPREAD_VETO: Current spread ${spreadBps.toFixed(2)} bps exceeds ${config.maxSpreadBps.toFixed(2)} bps cap`,
  });

  // Gate 3: ZERO_EDGE_VETO (includes Volatility Regime Filter [0.65, 2.50], Kelly > 0, and Spot DEX LONG-only constraint)
  const isSpotShortBlocked =
    config.executionVenue === 'SPOT_DEX_LONG_ONLY' &&
    evt.signalDirection === 'SHORT';
  const hasPositiveKelly = kelly.fullKellyPct > 0 && kelly.positionSizeUsd > 0;
  const hasValidSignal = evt.signalDirection !== 'NEUTRAL';
  const isVolRegimeValid = evt.volRegime.isRegimeValid;

  const gate3Passed =
    hasPositiveKelly &&
    hasValidSignal &&
    isVolRegimeValid &&
    !isSpotShortBlocked;

  let gate3Reason = 'Positive EVT Kelly edge and valid volatility energy regime';
  let gate3Code: RiskGateCode = 'ZERO_EDGE_VETO';
  if (isSpotShortBlocked) {
    gate3Code = 'SPOT_SHORT_VETO';
    gate3Reason =
      'SPOT_SHORT_VETO: BSC PancakeSwap V3 spot pool cannot short without lending/perp margin (LONG-only enforced)';
  } else if (!isVolRegimeValid) {
    gate3Reason = `ZERO_EDGE_VETO: Rolling 20-bar vol ratio ${evt.volRegime.energyRatio.toFixed(2)}x outside [0.65, 2.50]`;
  } else if (!hasPositiveKelly || !hasValidSignal) {
    gate3Reason = `ZERO_EDGE_VETO: Full Kelly ${(kelly.fullKellyPct * 100).toFixed(2)}% <= 0 or neutral tail signal`;
  }

  gates.push({
    gate: gate3Code,
    label: 'EVT Kelly Edge, Vol Regime & Venue Gate',
    passed: gate3Passed,
    measuredValue: `Kelly ${(kelly.quarterKellyPct * 100).toFixed(2)}% · Vol ${evt.volRegime.energyRatio.toFixed(2)}x · ${evt.signalDirection}`,
    thresholdValue: `Kelly > 0% · Vol [0.65, 2.50] · ${config.executionVenue === 'SPOT_DEX_LONG_ONLY' ? 'LONG only' : 'LONG/SHORT'}`,
    reason: gate3Reason,
  });

  // Gate 4: FEE_GATE_VETO
  const gate4Passed = expectedGrossProfitUsd > requiredGrossFloorUsd;
  gates.push({
    gate: 'FEE_GATE_VETO',
    label: 'Micro-Bankroll Round-Trip Fee Gate',
    passed: gate4Passed,
    measuredValue: `Gross $${expectedGrossProfitUsd.toFixed(4)} (${(expectedMovePct * 100).toFixed(2)}%)`,
    thresholdValue: `> Floor $${requiredGrossFloorUsd.toFixed(4)} (${breakevenMovePct.toFixed(2)}%)`,
    reason: gate4Passed
      ? `Expected gross profit ($${expectedGrossProfitUsd.toFixed(4)}) covers 2xBSC gas + 2xDEX fee + slippage + min edge ($${requiredGrossFloorUsd.toFixed(4)})`
      : `FEE_GATE_VETO: Expected gross $${expectedGrossProfitUsd.toFixed(4)} < required fee floor $${requiredGrossFloorUsd.toFixed(4)} (fee drag ${feeDragPctOfPosition.toFixed(2)}% on $${referenceSizeUsd.toFixed(2)} size)`,
  });

  // Determine first failing gate in strict sequential order
  let primaryVeto: RiskGateCode = 'PASS';
  let vetoReason = 'All sequential risk gates passed';

  for (const g of gates) {
    if (!g.passed) {
      primaryVeto = g.gate;
      vetoReason = g.reason;
      break;
    }
  }

  return {
    approved: primaryVeto === 'PASS',
    primaryVeto,
    vetoReason,
    gates,
    fullKellyPct: kelly.fullKellyPct,
    quarterKellyPct: kelly.quarterKellyPct,
    appliedTierCapPct: kelly.appliedTierCapPct,
    finalPositionPct: kelly.finalPositionPct,
    positionSizeUsd: kelly.positionSizeUsd,
    roundTripGasUsd,
    roundTripDexFeeUsd,
    slippageUsd,
    totalRoundTripFeeUsd,
    feeDragPctOfPosition,
    expectedGrossProfitUsd,
    expectedNetProfitUsd,
    requiredGrossFloorUsd,
    breakevenMovePct,
    killSwitchTriggered,
    dailyDrawdownPct,
  };
}
