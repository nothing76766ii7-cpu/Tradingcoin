import {
  BookTickerTelemetry,
  Candle,
  DataSourceMode,
  Timeframe,
} from './types';

/**
 * Deterministic Mulberry32 PRNG for reproducible Student-t (df=3) + Jump processes
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Samples standard normal N(0,1) via Box-Muller transform using provided PRNG
 */
export function sampleStandardNormal(rng: () => number): number {
  const u1 = Math.max(rng(), 1e-12);
  const u2 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

/**
 * Samples Student-t distribution with df=3 degrees of freedom:
 * T = Z / sqrt((Z1^2 + Z2^2 + Z3^2) / 3)
 */
export function sampleStudentTDf3(rng: () => number): number {
  const z = sampleStandardNormal(rng);
  const c1 = sampleStandardNormal(rng);
  const c2 = sampleStandardNormal(rng);
  const c3 = sampleStandardNormal(rng);
  const chiSq3 = c1 * c1 + c2 * c2 + c3 * c3;
  return z / Math.sqrt(Math.max(chiSq3 / 3.0, 1e-6));
}

export function getTimeframeMs(timeframe: Timeframe): number {
  switch (timeframe) {
    case '5m':
      return 5 * 60 * 1000;
    case '15m':
      return 15 * 60 * 1000;
    case '1h':
      return 60 * 60 * 1000;
  }
}

/**
 * Generates deterministic Student-t (df=3) + Poisson Jump BTCUSDT klines
 */
export function generateSyntheticKlines(
  timeframe: Timeframe = '15m',
  limit = 360,
  seed = 20261207
): Candle[] {
  const rng = createSeededRng(
    seed + (timeframe === '5m' ? 5 : timeframe === '15m' ? 15 : 60)
  );
  const stepMs = getTimeframeMs(timeframe);
  // Fixed anchor timestamp so tests and deterministic loads are reproducible
  const endTimestamp = 1765147200000;
  const startTimestamp = endTimestamp - (limit - 1) * stepMs;

  const baseScale =
    timeframe === '5m' ? 0.0014 : timeframe === '15m' ? 0.0022 : 0.0041;
  const candles: Candle[] = [];
  let price = 94250.0;

  for (let i = 0; i < limit; i++) {
    const timestamp = startTimestamp + i * stepMs;
    const tShock = sampleStudentTDf3(rng);
    // Clamp extreme Student-t realizations to realistic crypto flash bounds (+/- 4.8%)
    const clampedT = Math.max(-6.5, Math.min(6.5, tShock));

    // Volatility clustering regime wave
    const regimeWave = 1.0 + 0.32 * Math.sin((2 * Math.PI * i) / 55);

    // Occasional jump shock (6% probability per candle)
    const jumpRoll = rng();
    let jumpReturn = 0;
    if (jumpRoll > 0.94) {
      const jumpSign = rng() > 0.46 ? 1 : -1;
      jumpReturn = jumpSign * baseScale * (2.4 + rng() * 2.2);
    }

    const drift = 0.00004 * Math.cos(i / 28);
    const logReturn = drift + clampedT * baseScale * 0.55 * regimeWave + jumpReturn;

    const open = price;
    const close = Math.max(1000, open * Math.exp(logReturn));

    // Intrabar high/low excursions proportional to heavy tail activity
    const intrabarRange =
      Math.abs(close - open) +
      open * baseScale * (0.45 + Math.abs(sampleStandardNormal(rng)) * 0.65);
    const upperWickWeight = 0.35 + rng() * 0.3;
    const lowerWickWeight = 0.35 + rng() * 0.3;

    const high = Math.max(open, close) + intrabarRange * upperWickWeight;
    const low = Math.max(
      500,
      Math.min(open, close) - intrabarRange * lowerWickWeight
    );

    const volume =
      180 +
      Math.abs(logReturn / baseScale) * 145 +
      rng() * 95;

    candles.push({
      timestamp,
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume: Number(volume.toFixed(3)),
    });

    price = close;
  }

  return candles;
}

/**
 * Generates the next single deterministic candle from the previous candle using Student-t(df=3) + Jump
 */
export function generateNextSyntheticCandle(
  prevCandle: Candle,
  timeframe: Timeframe,
  stepSeed: number
): Candle {
  const rng = createSeededRng(stepSeed);
  const stepMs = getTimeframeMs(timeframe);
  const baseScale =
    timeframe === '5m' ? 0.0014 : timeframe === '15m' ? 0.0022 : 0.0041;

  const tShock = Math.max(-5.5, Math.min(5.5, sampleStudentTDf3(rng)));
  const jumpRoll = rng();
  const jumpReturn =
    jumpRoll > 0.88
      ? (rng() > 0.45 ? 1 : -1) * baseScale * (2.5 + rng() * 1.8)
      : 0;

  const logReturn = tShock * baseScale * 0.62 + jumpReturn;
  const open = prevCandle.close;
  const close = Math.max(1000, open * Math.exp(logReturn));
  const intrabarRange =
    Math.abs(close - open) +
    open * baseScale * (0.55 + Math.abs(sampleStandardNormal(rng)) * 0.75);

  const high = Math.max(open, close) + intrabarRange * (0.4 + rng() * 0.35);
  const low = Math.max(
    500,
    Math.min(open, close) - intrabarRange * (0.4 + rng() * 0.35)
  );
  const volume = 210 + Math.abs(logReturn / baseScale) * 160 + rng() * 80;

  return {
    timestamp: prevCandle.timestamp + stepMs,
    open: Number(open.toFixed(2)),
    high: Number(high.toFixed(2)),
    low: Number(low.toFixed(2)),
    close: Number(close.toFixed(2)),
    volume: Number(volume.toFixed(3)),
  };
}

export function createSyntheticBookTicker(
  lastPrice: number,
  seed = 101
): BookTickerTelemetry {
  const rng = createSeededRng(seed);
  // Realistic tight spread around 1.8 to 4.5 bps
  const spreadBps = Number((1.8 + rng() * 2.4).toFixed(2));
  const halfSpread = lastPrice * (spreadBps / 20000);
  const bidPrice = Number((lastPrice - halfSpread).toFixed(2));
  const askPrice = Number((lastPrice + halfSpread).toFixed(2));

  return {
    symbol: 'BTCUSDT',
    bidPrice,
    askPrice,
    midPrice: lastPrice,
    spreadBps,
    timestamp: Date.now(),
    source: 'SYNTHETIC_FALLBACK',
  };
}

export interface MarketDataBundle {
  candles: Candle[];
  bookTicker: BookTickerTelemetry;
  source: DataSourceMode;
  statusDetail: string;
}

/**
 * Attempts to fetch live public Binance REST klines and bookTicker for BTCUSDT,
 * falling back cleanly to the seeded Student-t (df=3) + jump generator on timeout/CORS/network block.
 */
export async function fetchMarketDataWithFallback(
  timeframe: Timeframe = '15m',
  limit = 360,
  forceSynthetic = false,
  seed = 20261207
): Promise<MarketDataBundle> {
  if (forceSynthetic) {
    const candles = generateSyntheticKlines(timeframe, limit, seed);
    const lastClose = candles[candles.length - 1]?.close ?? 95000;
    const bookTicker = createSyntheticBookTicker(lastClose, seed);
    return {
      candles,
      bookTicker,
      source: 'SYNTHETIC_FALLBACK',
      statusDetail: `Seeded Student-t (df=3) + Poisson Jump generator (${limit} bars, seed #${seed})`,
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3200);

  try {
    const klinesUrl = `https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=${timeframe}&limit=${limit}`;
    const tickerUrl = `https://api.binance.com/api/v3/ticker/bookTicker?symbol=BTCUSDT`;

    const [klinesRes, tickerRes] = await Promise.all([
      fetch(klinesUrl, { signal: controller.signal }),
      fetch(tickerUrl, { signal: controller.signal }),
    ]);

    clearTimeout(timeoutId);

    if (!klinesRes.ok || !tickerRes.ok) {
      throw new Error(`Binance REST returned ${klinesRes.status}/${tickerRes.status}`);
    }

    const rawKlines = (await klinesRes.json()) as Array<
      [number, string, string, string, string, string]
    >;
    const rawTicker = (await tickerRes.json()) as {
      symbol: string;
      bidPrice: string;
      askPrice: string;
    };

    if (!Array.isArray(rawKlines) || rawKlines.length < 50) {
      throw new Error('Insufficient klines returned from Binance REST');
    }

    const candles: Candle[] = rawKlines.map((k) => ({
      timestamp: Number(k[0]),
      open: parseFloat(k[1]),
      high: parseFloat(k[2]),
      low: parseFloat(k[3]),
      close: parseFloat(k[4]),
      volume: parseFloat(k[5]),
    }));

    const bidPrice = parseFloat(rawTicker.bidPrice);
    const askPrice = parseFloat(rawTicker.askPrice);
    const midPrice = (bidPrice + askPrice) / 2;
    const spreadBps =
      midPrice > 0 ? ((askPrice - bidPrice) / midPrice) * 10000 : 1.5;

    return {
      candles,
      bookTicker: {
        symbol: 'BTCUSDT',
        bidPrice,
        askPrice,
        midPrice,
        spreadBps: Number(Math.max(0.05, spreadBps).toFixed(2)),
        timestamp: Date.now(),
        source: 'BINANCE_LIVE',
      },
      source: 'BINANCE_LIVE',
      statusDetail: `Connected to Binance REST API (BTCUSDT ${timeframe}, ${candles.length} klines)`,
    };
  } catch {
    clearTimeout(timeoutId);
    const candles = generateSyntheticKlines(timeframe, limit, seed);
    const lastClose = candles[candles.length - 1]?.close ?? 95000;
    const bookTicker = createSyntheticBookTicker(lastClose, seed);
    return {
      candles,
      bookTicker,
      source: 'SYNTHETIC_FALLBACK',
      statusDetail: `Automatic fallback: Seeded Student-t (df=3) + Jump generator (${limit} bars, seed #${seed})`,
    };
  }
}
