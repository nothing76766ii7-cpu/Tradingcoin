import {
  Candle,
  EVTDiagnostics,
  GPDFitResult,
  SignalDirection,
  VolRegimeDiagnostics,
  WalkForwardCalibration,
} from './types';

export function computeLogReturns(candles: Candle[]): number[] {
  if (candles.length < 2) return [];
  const returns: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1].close;
    const curr = candles[i].close;
    if (prev > 0 && curr > 0) {
      returns.push(Math.log(curr / prev));
    } else {
      returns.push(0);
    }
  }
  return returns;
}

export function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

export function computeQuantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * Math.min(1, Math.max(0, q));
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function computeRollingVolRegime(
  candles: Candle[],
  windowSize = 20,
  minRatio = 0.65,
  maxRatio = 2.50
): VolRegimeDiagnostics {
  const returns = computeLogReturns(candles);
  const rollingVols: Array<{ timestamp: number; vol: number }> = [];

  for (let i = windowSize - 1; i < returns.length; i++) {
    const slice = returns.slice(i - windowSize + 1, i + 1);
    const mean = slice.reduce((acc, v) => acc + v, 0) / slice.length;
    const variance =
      slice.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) /
      Math.max(1, slice.length - 1);
    const stdev = Math.sqrt(Math.max(variance, 1e-12));
    rollingVols.push({
      timestamp: candles[i + 1]?.timestamp ?? Date.now(),
      vol: stdev,
    });
  }

  if (rollingVols.length === 0) {
    return {
      currentVol: 0.002,
      medianVol: 0.002,
      energyRatio: 1.0,
      minAllowedRatio: minRatio,
      maxAllowedRatio: maxRatio,
      isRegimeValid: true,
      rollingSeries: [],
    };
  }

  const allVolValues = rollingVols.map((d) => d.vol);
  const medianVol = Math.max(computeMedian(allVolValues), 1e-9);
  const currentVol = rollingVols[rollingVols.length - 1].vol;
  const energyRatio = currentVol / medianVol;
  const isRegimeValid = energyRatio >= minRatio && energyRatio <= maxRatio;

  const rollingSeries = rollingVols.map((item) => {
    const ratio = item.vol / medianVol;
    return {
      timestamp: item.timestamp,
      vol: item.vol,
      energyRatio: ratio,
      inBounds: ratio >= minRatio && ratio <= maxRatio,
    };
  });

  return {
    currentVol,
    medianVol,
    energyRatio,
    minAllowedRatio: minRatio,
    maxAllowedRatio: maxRatio,
    isRegimeValid,
    rollingSeries,
  };
}

/**
 * Peaks-Over-Threshold (POT) Generalized Pareto Distribution (GPD) Estimator
 * Uses Probability Weighted Moments (PWM / Hosking & Wallis 1987) with safe shape bounds
 * so that P(M > x) = p_u * [1 + xi * (x - u) / beta]^(-1/xi) is strictly well-defined.
 */
export function fitGPDTail(
  magnitudes: number[],
  tail: 'UP' | 'DOWN',
  percentile = 0.90
): GPDFitResult {
  const clean = magnitudes.filter((v) => Number.isFinite(v) && v > 0);
  const n = clean.length;

  if (n < 10) {
    return {
      tail,
      thresholdU: 0.003,
      exceedanceProbPu: 0.1,
      exceedanceCount: 1,
      totalObservations: n,
      xi: 0.12,
      beta: 0.0015,
      meanExcess: 0.0017,
      var99: 0.0065,
      es99: 0.0085,
      ksStatistic: 0.05,
    };
  }

  const thresholdU = Math.max(computeQuantile(clean, percentile), 1e-6);
  const excesses = clean
    .filter((v) => v > thresholdU)
    .map((v) => v - thresholdU)
    .sort((a, b) => a - b);

  const k = excesses.length;
  const exceedanceProbPu = Math.max(k / n, 1e-4);

  if (k < 4) {
    const fallbackBeta = Math.max(thresholdU * 0.35, 1e-5);
    return {
      tail,
      thresholdU,
      exceedanceProbPu,
      exceedanceCount: k,
      totalObservations: n,
      xi: 0.1,
      beta: fallbackBeta,
      meanExcess: fallbackBeta / 0.9,
      var99: thresholdU + fallbackBeta * 2.5,
      es99: thresholdU + fallbackBeta * 3.4,
      ksStatistic: 0.08,
    };
  }

  // PWM estimators: w0 = mean(excesses), w1 = sum(((k - j) / (k - 1)) * y_j) / k
  const w0 = excesses.reduce((acc, y) => acc + y, 0) / k;
  let w1Sum = 0;
  for (let j = 0; j < k; j++) {
    const weight = (k - 1 - j) / Math.max(1, k - 1);
    w1Sum += weight * excesses[j];
  }
  const w1 = Math.max(w1Sum / k, 1e-9);

  // Hosking & Wallis PWM formulas:
  // xi = 2 - w0 / (w0 - 2 * w1)
  // beta = (2 * w0 * w1) / (w0 - 2 * w1)
  const denom = Math.max(w0 - 2 * w1, w0 * 0.15, 1e-9);
  let rawXi = 2 - w0 / denom;
  // Clamp xi to [-0.35, 0.65] to prevent degenerate infinite moments in financial tail estimation
  const xi = Math.max(-0.35, Math.min(0.65, rawXi));
  const beta = Math.max((2 * w0 * w1) / denom, w0 * (1 - xi), 1e-6);

  // 99th percentile VaR and Expected Shortfall (ES)
  const targetProb = 0.01;
  const ratioProb = Math.max(exceedanceProbPu / targetProb, 1.0001);
  let var99 = thresholdU;
  if (Math.abs(xi) < 1e-5) {
    var99 = thresholdU + beta * Math.log(ratioProb);
  } else {
    var99 = thresholdU + (beta / xi) * (Math.pow(ratioProb, xi) - 1);
  }
  const es99 =
    xi < 0.95
      ? (var99 + beta - xi * thresholdU) / Math.max(1 - xi, 0.05)
      : var99 * 1.35;

  // Empirical Kolmogorov-Smirnov distance on exceedances
  let maxKs = 0;
  for (let j = 0; j < k; j++) {
    const y = excesses[j];
    const empiricalCdf = (j + 1) / k;
    const arg = 1 + (xi * y) / beta;
    const modelSurv =
      arg <= 1e-9
        ? 0
        : Math.abs(xi) < 1e-5
          ? Math.exp(-y / beta)
          : Math.pow(arg, -1 / xi);
    const modelCdf = 1 - modelSurv;
    const diff = Math.abs(empiricalCdf - modelCdf);
    if (diff > maxKs) maxKs = diff;
  }

  return {
    tail,
    thresholdU,
    exceedanceProbPu,
    exceedanceCount: k,
    totalObservations: n,
    xi,
    beta,
    meanExcess: w0,
    var99,
    es99,
    ksStatistic: maxKs,
  };
}

/**
 * Computes Exceedance Probability:
 * P(M > x) = p_u * [1 + xi * (x - u) / beta]^(-1/xi) for x >= u
 * For x < u, interpolates smoothly from 1.0 down to p_u.
 */
export function computeExceedanceProb(fit: GPDFitResult, x: number): number {
  if (x <= 0) return 1.0;
  const { thresholdU: u, exceedanceProbPu: pu, xi, beta } = fit;
  if (x < u) {
    // Smooth exponential bridge from P(M > 0) = 1 to P(M > u) = p_u
    const frac = x / Math.max(u, 1e-9);
    return Math.pow(pu, frac);
  }
  const excess = x - u;
  if (Math.abs(xi) < 1e-6) {
    return pu * Math.exp(-excess / Math.max(beta, 1e-9));
  }
  const inner = 1 + (xi * excess) / Math.max(beta, 1e-9);
  if (inner <= 1e-9) {
    return 0;
  }
  const prob = pu * Math.pow(inner, -1 / xi);
  return Math.max(0, Math.min(1, prob));
}

/**
 * Walk-forward empirical calibration of win probability and payoff ratio
 * across historical candles vs baseline heuristic.
 */
export function computeWalkForwardCalibration(
  candles: Candle[],
  upFit: GPDFitResult,
  downFit: GPDFitResult,
  useEmpirical = true
): WalkForwardCalibration {
  const baselineWinProb = 0.535;
  const baselinePayoffRatio = 1.65;

  if (candles.length < 60) {
    return {
      empiricalWinProb: baselineWinProb,
      empiricalPayoffRatio: baselinePayoffRatio,
      sampleTradesCount: 0,
      baselineWinProb,
      baselinePayoffRatio,
      useEmpirical,
      activeWinProb: baselineWinProb,
      activePayoffRatio: baselinePayoffRatio,
    };
  }

  const tpMove = Math.max(upFit.thresholdU * 1.45, 0.0045);
  const slMove = Math.max(downFit.thresholdU * 0.9, 0.0028);

  let wins = 0;
  let losses = 0;
  let sumWinPct = 0;
  let sumLossPct = 0;

  const lookahead = 8;
  for (let i = 25; i < candles.length - lookahead; i++) {
    const prevClose = candles[i - 1].close;
    const currClose = candles[i].close;
    const r = Math.log(currClose / prevClose);

    // Check if bar i triggered a tail impulse above 75% of thresholdU
    let dir: 'LONG' | 'SHORT' | null = null;
    if (r > upFit.thresholdU * 0.75) {
      dir = 'LONG';
    } else if (-r > downFit.thresholdU * 0.75) {
      dir = 'SHORT';
    }
    if (!dir) continue;

    const entry = currClose;
    const tp = dir === 'LONG' ? entry * (1 + tpMove) : entry * (1 - tpMove);
    const sl = dir === 'LONG' ? entry * (1 - slMove) : entry * (1 + slMove);

    let resolved = false;
    for (let j = i + 1; j <= i + lookahead; j++) {
      const bar = candles[j];
      if (dir === 'LONG') {
        if (bar.low <= sl) {
          losses++;
          sumLossPct += slMove;
          resolved = true;
          break;
        }
        if (bar.high >= tp) {
          wins++;
          sumWinPct += tpMove;
          resolved = true;
          break;
        }
      } else {
        if (bar.high >= sl) {
          losses++;
          sumLossPct += slMove;
          resolved = true;
          break;
        }
        if (bar.low <= tp) {
          wins++;
          sumWinPct += tpMove;
          resolved = true;
          break;
        }
      }
    }

    if (!resolved) {
      const exitClose = candles[i + lookahead].close;
      const move =
        dir === 'LONG'
          ? (exitClose - entry) / entry
          : (entry - exitClose) / entry;
      if (move >= 0) {
        wins++;
        sumWinPct += Math.max(move, 0.0005);
      } else {
        losses++;
        sumLossPct += Math.max(-move, 0.0005);
      }
    }
  }

  const totalSamples = wins + losses;
  if (totalSamples < 5) {
    return {
      empiricalWinProb: baselineWinProb,
      empiricalPayoffRatio: baselinePayoffRatio,
      sampleTradesCount: totalSamples,
      baselineWinProb,
      baselinePayoffRatio,
      useEmpirical,
      activeWinProb: baselineWinProb,
      activePayoffRatio: baselinePayoffRatio,
    };
  }

  const empiricalWinProb = Math.max(0.35, Math.min(0.78, wins / totalSamples));
  const avgWin = wins > 0 ? sumWinPct / wins : tpMove;
  const avgLoss = losses > 0 ? sumLossPct / losses : slMove;
  const empiricalPayoffRatio = Math.max(
    0.8,
    Math.min(3.5, avgWin / Math.max(avgLoss, 1e-6))
  );

  return {
    empiricalWinProb,
    empiricalPayoffRatio,
    sampleTradesCount: totalSamples,
    baselineWinProb,
    baselinePayoffRatio,
    useEmpirical,
    activeWinProb: useEmpirical ? empiricalWinProb : baselineWinProb,
    activePayoffRatio: useEmpirical ? empiricalPayoffRatio : baselinePayoffRatio,
  };
}

export function analyzeEVTTails(
  candles: Candle[],
  percentile = 0.90,
  useEmpiricalCalibration = true
): EVTDiagnostics {
  const logReturns = computeLogReturns(candles);
  const upReturns = logReturns.filter((r) => r > 0);
  const downReturns = logReturns.filter((r) => r < 0).map((r) => -r);

  const upTailFit = fitGPDTail(upReturns, 'UP', percentile);
  const downTailFit = fitGPDTail(downReturns, 'DOWN', percentile);
  const volRegime = computeRollingVolRegime(candles, 20, 0.65, 2.50);

  // Target exceedance move x based on 1.35x average thresholdU or 1.8x currentVol
  const baseTargetMove = Math.max(
    (upTailFit.thresholdU + downTailFit.thresholdU) * 0.7,
    volRegime.currentVol * 1.8,
    0.0045
  );
  const targetMovePct = Math.min(Math.max(baseTargetMove, 0.0035), 0.035);
  const stopMovePct = Math.max(targetMovePct * 0.58, 0.0022);

  const upExceedanceProbAtTarget = computeExceedanceProb(
    upTailFit,
    targetMovePct
  );
  const downExceedanceProbAtTarget = computeExceedanceProb(
    downTailFit,
    targetMovePct
  );

  const tailAsymmetryRatio =
    upExceedanceProbAtTarget / Math.max(downExceedanceProbAtTarget, 1e-6);

  // Short-term momentum confirmation over last 3 returns
  const recentReturns = logReturns.slice(-3);
  const recentDrift = recentReturns.reduce((acc, v) => acc + v, 0);

  let signalDirection: SignalDirection = 'NEUTRAL';
  let signalStrength = 0;

  if (tailAsymmetryRatio >= 1.08 || (tailAsymmetryRatio >= 0.96 && recentDrift > 0)) {
    signalDirection = 'LONG';
    signalStrength = Math.min(1, Math.abs(tailAsymmetryRatio - 1) * 2.5 + 0.35);
  } else if (
    tailAsymmetryRatio <= 0.92 ||
    (tailAsymmetryRatio <= 1.04 && recentDrift < 0)
  ) {
    signalDirection = 'SHORT';
    signalStrength = Math.min(
      1,
      Math.abs(1 / Math.max(tailAsymmetryRatio, 0.1) - 1) * 2.5 + 0.35
    );
  }

  const calibration = computeWalkForwardCalibration(
    candles,
    upTailFit,
    downTailFit,
    useEmpiricalCalibration
  );

  // Generate exceedance probability curve from 0.10% to 2.50% move
  const exceedanceCurve: Array<{
    xPct: number;
    upProb: number;
    downProb: number;
  }> = [];
  const maxCurveX = Math.max(
    upTailFit.var99 * 1.25,
    downTailFit.var99 * 1.25,
    0.02
  );
  const steps = 28;
  for (let s = 1; s <= steps; s++) {
    const x = (maxCurveX * s) / steps;
    exceedanceCurve.push({
      xPct: x * 100,
      upProb: computeExceedanceProb(upTailFit, x),
      downProb: computeExceedanceProb(downTailFit, x),
    });
  }

  return {
    logReturns,
    upTailFit,
    downTailFit,
    volRegime,
    calibration,
    upExceedanceProbAtTarget,
    downExceedanceProbAtTarget,
    tailAsymmetryRatio,
    signalDirection,
    signalStrength,
    targetMovePct,
    stopMovePct,
    exceedanceCurve,
  };
}
