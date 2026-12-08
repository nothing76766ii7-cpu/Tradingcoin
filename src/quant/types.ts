export const SAFETY_LOCK = {
  MODE: 'paper' as const,
  LIVE_TRADING_ENABLED: false as const,
  PRIVATE_KEYS_LOADED: false as const,
  WALLET_SIGNING_ALLOWED: false as const,
};

export type Timeframe = '5m' | '15m' | '1h';
export type DataSourceMode = 'BINANCE_LIVE' | 'SYNTHETIC_FALLBACK';
export type ExecutionVenue = 'SPOT_DEX_LONG_ONLY' | 'PERP_PAPER_LONG_SHORT';
export type SignalDirection = 'LONG' | 'SHORT' | 'NEUTRAL';

export interface Candle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface BookTickerTelemetry {
  symbol: string;
  bidPrice: number;
  askPrice: number;
  midPrice: number;
  spreadBps: number;
  timestamp: number;
  source: DataSourceMode;
}

export interface GPDFitResult {
  tail: 'UP' | 'DOWN';
  thresholdU: number;
  exceedanceProbPu: number;
  exceedanceCount: number;
  totalObservations: number;
  xi: number; // shape parameter
  beta: number; // scale parameter
  meanExcess: number;
  var99: number;
  es99: number;
  ksStatistic: number;
}

export interface VolRegimeDiagnostics {
  currentVol: number;
  medianVol: number;
  energyRatio: number;
  minAllowedRatio: number;
  maxAllowedRatio: number;
  isRegimeValid: boolean;
  rollingSeries: Array<{
    timestamp: number;
    vol: number;
    energyRatio: number;
    inBounds: boolean;
  }>;
}

export interface WalkForwardCalibration {
  empiricalWinProb: number;
  empiricalPayoffRatio: number;
  sampleTradesCount: number;
  baselineWinProb: number;
  baselinePayoffRatio: number;
  useEmpirical: boolean;
  activeWinProb: number;
  activePayoffRatio: number;
}

export interface EVTDiagnostics {
  logReturns: number[];
  upTailFit: GPDFitResult;
  downTailFit: GPDFitResult;
  volRegime: VolRegimeDiagnostics;
  calibration: WalkForwardCalibration;
  upExceedanceProbAtTarget: number;
  downExceedanceProbAtTarget: number;
  tailAsymmetryRatio: number;
  signalDirection: SignalDirection;
  signalStrength: number;
  targetMovePct: number;
  stopMovePct: number;
  exceedanceCurve: Array<{
    xPct: number;
    upProb: number;
    downProb: number;
  }>;
}

export type RiskGateCode =
  | 'PASS'
  | 'KILL_SWITCH_ACTIVE'
  | 'SPREAD_VETO'
  | 'ZERO_EDGE_VETO'
  | 'FEE_GATE_VETO'
  | 'SPOT_SHORT_VETO';

export interface RiskConfig {
  startingBankrollUsd: number;
  currentBankrollUsd: number;
  dailyPnlUsd: number;
  maxDailyDrawdownPct: number; // 0.15 = 15%
  kellyFractionMultiplier: number; // 0.25 = 1/4 Kelly
  microBankrollThresholdUsd: number; // $25.00
  microCapPct: number; // 0.50 = 50% when < $25
  standardCapPct: number; // 0.02 = 2% when >= $25
  maxSpreadBps: number; // 15 bps
  bscGasPerTxUsd: number; // e.g., $0.015 or $0.01 per BSC swap
  dexFeeBps: number; // e.g., 5 bps (0.05% PancakeSwap V3 tier)
  slippageBps: number; // e.g., 5 bps
  minNetEdgeUsd: number; // e.g., $0.002
  executionVenue: ExecutionVenue;
  maxHoldBars: number; // e.g., 12 bars
}

export interface RiskGateStep {
  gate: RiskGateCode;
  label: string;
  passed: boolean;
  measuredValue: string;
  thresholdValue: string;
  reason: string;
}

export interface RiskAuditResult {
  approved: boolean;
  primaryVeto: RiskGateCode;
  vetoReason: string;
  gates: RiskGateStep[];
  fullKellyPct: number;
  quarterKellyPct: number;
  appliedTierCapPct: number;
  finalPositionPct: number;
  positionSizeUsd: number;
  roundTripGasUsd: number;
  roundTripDexFeeUsd: number;
  slippageUsd: number;
  totalRoundTripFeeUsd: number;
  feeDragPctOfPosition: number;
  expectedGrossProfitUsd: number;
  expectedNetProfitUsd: number;
  requiredGrossFloorUsd: number;
  breakevenMovePct: number;
  killSwitchTriggered: boolean;
  dailyDrawdownPct: number;
}

export type ExitReason = 'TP_HIT' | 'SL_HIT' | 'TIME_STOP' | 'MANUAL_CLOSE' | 'KILL_SWITCH_FLATTEN';

export interface PaperPosition {
  id: string;
  direction: 'LONG' | 'SHORT';
  entryPrice: number;
  sizeUsd: number;
  tpPrice: number;
  slPrice: number;
  feeUsd: number;
  openedAt: number;
  openedBarIndex: number;
  maxHoldBars: number;
}

export interface ClosedPaperTrade {
  id: string;
  direction: 'LONG' | 'SHORT';
  entryPrice: number;
  exitPrice: number;
  sizeUsd: number;
  tpPrice: number;
  slPrice: number;
  grossPnlUsd: number;
  feeUsd: number;
  netPnlUsd: number;
  returnPct: number;
  exitReason: ExitReason;
  openedAt: number;
  closedAt: number;
  barsHeld: number;
  bankrollAfterUsd: number;
}

export interface VetoRecord {
  id: string;
  timestamp: number;
  symbol: string;
  timeframe: Timeframe;
  signalDirection: SignalDirection;
  vetoCode: RiskGateCode;
  reason: string;
  price: number;
  spreadBps: number;
  energyRatio: number;
  positionSizeUsd: number;
  expectedGrossUsd: number;
  requiredFloorUsd: number;
}

export interface BacktestMetrics {
  initialBankrollUsd: number;
  finalBankrollUsd: number;
  netProfitUsd: number;
  totalReturnPct: number;
  maxDrawdownPct: number;
  winRatePct: number;
  profitFactor: number;
  sharpeRatio: number;
  totalTrades: number;
  tpHits: number;
  slHits: number;
  timeStops: number;
  totalFeesPaidUsd: number;
  totalVetoes: number;
  vetoBreakdown: Record<string, number>;
  killSwitchTriggeredAtBar: number | null;
}

export interface BacktestPoint {
  timestamp: number;
  barIndex: number;
  price: number;
  equityUsd: number;
  baselineEquityUsd: number;
  drawdownPct: number;
}

export interface BacktestResult {
  metrics: BacktestMetrics;
  equityCurve: BacktestPoint[];
  trades: ClosedPaperTrade[];
  vetoes: VetoRecord[];
}
