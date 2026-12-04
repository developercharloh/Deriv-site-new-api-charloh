import { aroonSnapshot } from '@/external/indicators';
import {
    calculateMacdSeries,
    type Candle,
} from './matches-signal-strategy';

export const RISE_FALL_CANDLE_SECONDS = 60;
export const RISE_FALL_HISTORY_COUNT = 120;
export const RISE_FALL_HMA_PERIOD = 9;
export const RISE_FALL_RSI_PERIOD = 14;
export const RISE_FALL_STOCH_PERIOD = 14;
export const RISE_FALL_STOCH_K_SMOOTHING = 3;
export const RISE_FALL_STOCH_D_SMOOTHING = 3;
export const RISE_FALL_AROON_PERIOD = 25;
export const RISE_FALL_AD_LENGTH = 10;
export const RISE_FALL_MACD_FAST_PERIOD = 12;
export const RISE_FALL_MACD_SLOW_PERIOD = 26;
export const RISE_FALL_MACD_SIGNAL_PERIOD = 9;

export type RiseFallSide = 'RISE' | 'FALL';
export type RiseFallSignal = RiseFallSide | 'WAIT';
export type RiseFallAnalysisReason =
    | 'waiting_for_candles'
    | 'stale_candle'
    | 'indicators_warming'
    | 'conditions_not_met'
    | 'ready_rise'
    | 'ready_fall';

export interface RiseFallChecks {
    hma: boolean;
    stochRsi: boolean;
    aroon: boolean;
    advanceDecline: boolean;
    macd: boolean;
}

export interface RiseFallAnalysis {
    candleTime: number | null;
    candleOpen: number | null;
    candleClose: number | null;
    hma: number | null;
    stochRsiK: number | null;
    stochRsiD: number | null;
    aroonUp: number | null;
    aroonDown: number | null;
    advanceDecline: number | null;
    macdHistogram: number | null;
    previousMacdHistogram: number | null;
    riseChecks: RiseFallChecks;
    fallChecks: RiseFallChecks;
    signal: RiseFallSignal;
    reason: RiseFallAnalysisReason;
}

export interface RiseFallLockedSignal {
    symbolCode: string;
    symbolLabel: string;
    side: RiseFallSide;
    candleTime: number;
    lockedAt: number;
    analysis: RiseFallAnalysis;
    candles: Candle[];
}

const emptyChecks = (): RiseFallChecks => ({
    hma: false,
    stochRsi: false,
    aroon: false,
    advanceDecline: false,
    macd: false,
});

const emptyAnalysis = (
    reason: RiseFallAnalysisReason,
    candleTime: number | null = null,
): RiseFallAnalysis => ({
    candleTime,
    candleOpen: null,
    candleClose: null,
    hma: null,
    stochRsiK: null,
    stochRsiD: null,
    aroonUp: null,
    aroonDown: null,
    advanceDecline: null,
    macdHistogram: null,
    previousMacdHistogram: null,
    riseChecks: emptyChecks(),
    fallChecks: emptyChecks(),
    signal: 'WAIT',
    reason,
});

const finiteNumber = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

const timeOf = (candle: any): number | null =>
    finiteNumber(candle?.time ?? candle?.open_time ?? candle?.epoch);

const weightedMovingAverageAt = (
    values: Array<number | null>,
    endIndex: number,
    period: number,
): number | null => {
    if (period < 1 || endIndex + 1 < period) return null;
    const startIndex = endIndex - period + 1;
    let weightedSum = 0;
    let weightTotal = 0;
    for (let index = 0; index < period; index += 1) {
        const value = values[startIndex + index];
        if (value === null || value === undefined || !Number.isFinite(value)) return null;
        const weight = index + 1;
        weightedSum += value * weight;
        weightTotal += weight;
    }
    return weightTotal ? weightedSum / weightTotal : null;
};

export function calculateHullMovingAverageSeries(
    values: number[],
    period = RISE_FALL_HMA_PERIOD,
): Array<number | null> {
    const size = Math.floor(Number(period));
    if (!Number.isFinite(size) || size < 2) return values.map(() => null);
    const halfPeriod = Math.max(1, Math.floor(size / 2));
    const rootPeriod = Math.max(1, Math.floor(Math.sqrt(size)));
    const raw = values.map((_, index) => {
        const half = weightedMovingAverageAt(values, index, halfPeriod);
        const full = weightedMovingAverageAt(values, index, size);
        return half === null || full === null ? null : 2 * half - full;
    });
    return raw.map((_, index) => weightedMovingAverageAt(raw, index, rootPeriod));
}

function calculateRsiSeries(values: number[], period: number): Array<number | null> {
    const result: Array<number | null> = Array(values.length).fill(null);
    if (values.length <= period || period < 2) return result;

    let averageGain = 0;
    let averageLoss = 0;
    for (let index = 1; index <= period; index += 1) {
        const change = values[index] - values[index - 1];
        if (change > 0) averageGain += change;
        else averageLoss -= change;
    }
    averageGain /= period;
    averageLoss /= period;

    const toRsi = (gain: number, loss: number) => {
        if (loss === 0) return gain === 0 ? 50 : 100;
        return 100 - 100 / (1 + gain / loss);
    };
    result[period] = toRsi(averageGain, averageLoss);

    for (let index = period + 1; index < values.length; index += 1) {
        const change = values[index] - values[index - 1];
        const gain = Math.max(0, change);
        const loss = Math.max(0, -change);
        averageGain = (averageGain * (period - 1) + gain) / period;
        averageLoss = (averageLoss * (period - 1) + loss) / period;
        result[index] = toRsi(averageGain, averageLoss);
    }
    return result;
}

const simpleMovingAverageAt = (
    values: Array<number | null>,
    endIndex: number,
    period: number,
): number | null => {
    if (period < 1 || endIndex + 1 < period) return null;
    const window = values.slice(endIndex - period + 1, endIndex + 1);
    if (window.length !== period || window.some(value => value === null || !Number.isFinite(value))) return null;
    return (window as number[]).reduce((sum, value) => sum + value, 0) / period;
};

export function calculateStochRsiSeries(
    closes: number[],
    rsiPeriod = RISE_FALL_RSI_PERIOD,
    stochPeriod = RISE_FALL_STOCH_PERIOD,
    kSmoothing = RISE_FALL_STOCH_K_SMOOTHING,
    dSmoothing = RISE_FALL_STOCH_D_SMOOTHING,
): Array<{ k: number; d: number } | null> {
    const rsi = calculateRsiSeries(closes, rsiPeriod);
    const rawStoch = rsi.map((value, index) => {
        if (value === null || index + 1 < stochPeriod) return null;
        const window = rsi.slice(index - stochPeriod + 1, index + 1);
        if (window.some(item => item === null)) return null;
        const min = Math.min(...(window as number[]));
        const max = Math.max(...(window as number[]));
        return max === min ? 50 : ((value - min) / (max - min)) * 100;
    });
    const kSeries = rawStoch.map((_, index) => simpleMovingAverageAt(rawStoch, index, kSmoothing));
    const dSeries = kSeries.map((_, index) => simpleMovingAverageAt(kSeries, index, dSmoothing));
    return closes.map((_, index) => {
        const k = kSeries[index];
        const d = dSeries[index];
        return k === null || d === null ? null : { k, d };
    });
}

/**
 * Matches TradingView's built-in Advance/Decline study: count rising and
 * falling candles over the selected length, then divide advances by declines.
 * When there are no declining candles, TradingView returns the advance count.
 */
export function calculateAdvanceDeclineSeries(
    candles: Array<Pick<Candle, 'open' | 'close'>>,
    length = RISE_FALL_AD_LENGTH,
): Array<number | null> {
    const windowLength = Math.floor(Number(length));
    if (!Number.isFinite(windowLength) || windowLength < 1) {
        return candles.map(() => null);
    }

    return candles.map((_, index) => {
        if (index + 1 < windowLength) return null;

        let advances = 0;
        let declines = 0;
        for (let cursor = index - windowLength + 1; cursor <= index; cursor += 1) {
            const candle = candles[cursor];
            if (candle.close > candle.open) advances += 1;
            else if (candle.close < candle.open) declines += 1;
        }

        return declines === 0 ? advances : advances / declines;
    });
}

export function evaluateRiseFallChecks(values: {
    close: number;
    hma: number;
    stochRsiK: number;
    stochRsiD: number;
    aroonUp: number;
    aroonDown: number;
    advanceDecline: number;
    macdHistogram: number;
    previousMacdHistogram: number;
}): { signal: RiseFallSignal; riseChecks: RiseFallChecks; fallChecks: RiseFallChecks } {
    const riseChecks: RiseFallChecks = {
        hma: values.close > values.hma,
        stochRsi: values.stochRsiK > values.stochRsiD,
        aroon: values.aroonUp > 70 && values.aroonDown < 30,
        advanceDecline: values.advanceDecline > 2,
        // Dark-blue histogram bars are positive and growing; faded blue fails.
        macd: values.macdHistogram > 0 && values.macdHistogram > values.previousMacdHistogram,
    };
    const fallChecks: RiseFallChecks = {
        hma: values.close < values.hma,
        stochRsi: values.stochRsiK < values.stochRsiD,
        aroon: values.aroonUp < 30 && values.aroonDown > 70,
        advanceDecline: values.advanceDecline < 2,
        // Dark-red histogram bars are negative and getting lower; faded red fails.
        macd: values.macdHistogram < 0 && values.macdHistogram < values.previousMacdHistogram,
    };
    const allPass = (checks: RiseFallChecks) => Object.values(checks).every(Boolean);
    const signal = allPass(riseChecks) ? 'RISE' : allPass(fallChecks) ? 'FALL' : 'WAIT';
    return { signal, riseChecks, fallChecks };
}

export function analyzeRiseFallCandles({
    candles,
    expectedCandleTime,
}: {
    candles: unknown;
    expectedCandleTime: number;
}): RiseFallAnalysis {
    const normalized = (Array.isArray(candles) ? candles : [])
        .map((candle: any) => ({
            time: timeOf(candle),
            open: finiteNumber(candle?.open),
            high: finiteNumber(candle?.high),
            low: finiteNumber(candle?.low),
            close: finiteNumber(candle?.close),
        }))
        .filter((candle): candle is {
            time: number; open: number; high: number; low: number; close: number;
        } =>
            candle.time !== null &&
            candle.open !== null &&
            candle.high !== null &&
            candle.low !== null &&
            candle.close !== null
        )
        .sort((left, right) => left.time - right.time) as Candle[];

    const current = normalized[normalized.length - 1];
    if (!current) return emptyAnalysis('waiting_for_candles');
    if (current.time !== expectedCandleTime) return emptyAnalysis('stale_candle', current.time);

    const closes = normalized.map(candle => candle.close);
    const hma = calculateHullMovingAverageSeries(closes).at(-1) ?? null;
    const stochRsi = calculateStochRsiSeries(closes).at(-1) ?? null;
    const aroon = aroonSnapshot(normalized, { periods: RISE_FALL_AROON_PERIOD });
    const advanceDecline = calculateAdvanceDeclineSeries(normalized).at(-1) ?? null;
    const macd = calculateMacdSeries(
        normalized,
        RISE_FALL_MACD_FAST_PERIOD,
        RISE_FALL_MACD_SLOW_PERIOD,
        RISE_FALL_MACD_SIGNAL_PERIOD,
    );
    const currentMacd = macd[macd.length - 1];
    const previousMacd = macd[macd.length - 2];
    if (
        hma === null ||
        stochRsi === null ||
        !aroon ||
        advanceDecline === null ||
        !currentMacd ||
        !previousMacd
    ) {
        return {
            ...emptyAnalysis('indicators_warming', current.time),
            candleOpen: current.open,
            candleClose: current.close,
        };
    }

    const { signal, riseChecks, fallChecks } = evaluateRiseFallChecks({
        close: current.close,
        hma,
        stochRsiK: stochRsi.k,
        stochRsiD: stochRsi.d,
        aroonUp: aroon.up,
        aroonDown: aroon.down,
        advanceDecline,
        macdHistogram: currentMacd.histogram,
        previousMacdHistogram: previousMacd.histogram,
    });

    return {
        candleTime: current.time,
        candleOpen: current.open,
        candleClose: current.close,
        hma,
        stochRsiK: stochRsi.k,
        stochRsiD: stochRsi.d,
        aroonUp: aroon.up,
        aroonDown: aroon.down,
        advanceDecline,
        macdHistogram: currentMacd.histogram,
        previousMacdHistogram: previousMacd.histogram,
        riseChecks,
        fallChecks,
        signal,
        reason: signal === 'RISE'
            ? 'ready_rise'
            : signal === 'FALL' ? 'ready_fall' : 'conditions_not_met',
    };
}

export function shouldRetainRiseFallSignal({
    signalCandleTime,
    currentCandleTime,
    feedFresh,
}: {
    signalCandleTime: number;
    currentCandleTime: number | null;
    feedFresh: boolean;
}): boolean {
    return feedFresh &&
        currentCandleTime !== null &&
        currentCandleTime === signalCandleTime;
}
