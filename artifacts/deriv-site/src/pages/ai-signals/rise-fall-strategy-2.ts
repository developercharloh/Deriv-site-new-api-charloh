import { calculateMacdSeries, type Candle } from './matches-signal-strategy';

export const RISE_FALL_2_CHAIKIN_RANGE_PERIOD = 10;
export const RISE_FALL_2_CHAIKIN_ROC_PERIOD = 10;
export const RISE_FALL_2_CHAIKIN_SMOOTHING_PERIOD = 4;
export const RISE_FALL_2_KST_ROC_PERIODS = [10, 15, 20, 30] as const;
export const RISE_FALL_2_KST_SMOOTHING_PERIODS = [10, 10, 10, 15] as const;
export const RISE_FALL_2_KST_SIGNAL_PERIOD = 9;
export const RISE_FALL_2_CONNORS_PRICE_RSI_PERIOD = 2;
export const RISE_FALL_2_CONNORS_STREAK_RSI_PERIOD = 3;
export const RISE_FALL_2_CONNORS_RANK_PERIOD = 100;
export const RISE_FALL_2_MACD_FAST_PERIOD = 12;
export const RISE_FALL_2_MACD_SLOW_PERIOD = 26;
export const RISE_FALL_2_MACD_SIGNAL_PERIOD = 9;
export const RISE_FALL_2_KST_MIN_GAP = 4;

export type RiseFallStrategy2Side = 'RISE' | 'FALL';
export type RiseFallStrategy2Signal = RiseFallStrategy2Side | 'WAIT';

export interface RiseFallStrategy2Checks {
    chaikinVolatility: boolean;
    kst: boolean;
    connorsRsi: boolean;
    macd: boolean;
}

export interface RiseFallStrategy2Analysis {
    candleTime: number | null;
    chaikinVolatility: number | null;
    kst: number | null;
    kstSignal: number | null;
    kstGap: number | null;
    connorsRsi: number | null;
    macdHistogram: number | null;
    previousMacdHistogram: number | null;
    riseChecks: RiseFallStrategy2Checks;
    fallChecks: RiseFallStrategy2Checks;
    signal: RiseFallStrategy2Signal;
    reason: 'waiting_for_candles' | 'stale_candle' | 'indicators_warming' | 'conditions_not_met' | 'ready_rise' | 'ready_fall';
}

const emptyChecks = (): RiseFallStrategy2Checks => ({
    chaikinVolatility: false,
    kst: false,
    connorsRsi: false,
    macd: false,
});

const emptyAnalysis = (
    reason: RiseFallStrategy2Analysis['reason'],
    candleTime: number | null = null,
): RiseFallStrategy2Analysis => ({
    candleTime,
    chaikinVolatility: null,
    kst: null,
    kstSignal: null,
    kstGap: null,
    connorsRsi: null,
    macdHistogram: null,
    previousMacdHistogram: null,
    riseChecks: emptyChecks(),
    fallChecks: emptyChecks(),
    signal: 'WAIT',
    reason,
});

const smaAt = (values: Array<number | null>, index: number, period: number): number | null => {
    if (index + 1 < period) return null;
    const window = values.slice(index - period + 1, index + 1);
    if (window.length !== period || window.some(value => value === null || !Number.isFinite(value))) return null;
    return (window as number[]).reduce((sum, value) => sum + value, 0) / period;
};

const emaSeries = (values: number[], period: number): Array<number | null> => {
    const result: Array<number | null> = Array(values.length).fill(null);
    if (!Number.isInteger(period) || period < 1 || values.length < period) return result;
    const seedIndex = period - 1;
    let previous = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
    result[seedIndex] = previous;
    const alpha = 2 / (period + 1);
    for (let index = period; index < values.length; index += 1) {
        previous = values[index] * alpha + previous * (1 - alpha);
        result[index] = previous;
    }
    return result;
};

const rocSeries = (values: number[]): Array<number | null> =>
    values.map((value, index) => {
        const previous = values[index - 1];
        if (index === 0 || previous === undefined || previous === 0) return null;
        return ((value - previous) / Math.abs(previous)) * 100;
    });

const multiPeriodRoc = (values: number[], period: number): Array<number | null> =>
    values.map((value, index) => {
        const previous = values[index - period];
        if (index < period || previous === undefined || previous === 0) return null;
        return ((value - previous) / Math.abs(previous)) * 100;
    });

export function calculateChaikinVolatilitySeries(
    candles: Candle[],
    rangePeriod = RISE_FALL_2_CHAIKIN_RANGE_PERIOD,
    rocPeriod = RISE_FALL_2_CHAIKIN_ROC_PERIOD,
    smoothingPeriod = RISE_FALL_2_CHAIKIN_SMOOTHING_PERIOD,
): Array<number | null> {
    const rangeEma = emaSeries(candles.map(candle => candle.high - candle.low), rangePeriod);
    const rawRoc = rangeEma.map((value, index) => {
        const previous = rangeEma[index - rocPeriod];
        if (value === null || index < rocPeriod || previous === null || previous === undefined || previous === 0) {
            return null;
        }
        return ((value - previous) / Math.abs(previous)) * 100;
    });
    return rawRoc.map((_, index) => smaAt(rawRoc, index, smoothingPeriod));
}

export interface KstPoint {
    value: number;
    signal: number;
}

export function calculateKstSeries(
    closes: number[],
    rocPeriods: readonly number[] = RISE_FALL_2_KST_ROC_PERIODS,
    smoothingPeriods: readonly number[] = RISE_FALL_2_KST_SMOOTHING_PERIODS,
    signalPeriod = RISE_FALL_2_KST_SIGNAL_PERIOD,
): Array<KstPoint | null> {
    if (
        rocPeriods.length !== 4 ||
        smoothingPeriods.length !== 4 ||
        [...rocPeriods, ...smoothingPeriods, signalPeriod].some(period => !Number.isInteger(period) || period < 1)
    ) {
        return closes.map(() => null);
    }
    const smoothedRocs = rocPeriods.map((period, index) => {
        const raw = multiPeriodRoc(closes, period);
        return raw.map((_, offset) => smaAt(raw, offset, smoothingPeriods[index]));
    });
    const kst = closes.map((_, index) => {
        const components = smoothedRocs.map(series => series[index]);
        if (components.some(value => value === null || value === undefined)) return null;
        return components.reduce((sum, value, weight) => sum + Number(value) * (weight + 1), 0);
    });
    const signal = kst.map((_, index) => smaAt(kst, index, signalPeriod));
    return closes.map((_, index) => {
        const value = kst[index];
        const signalValue = signal[index];
        return value === null || signalValue === null || value === undefined || signalValue === undefined
            ? null
            : { value, signal: signalValue };
    });
}

const rsiSeries = (values: number[], period: number): Array<number | null> => {
    const result: Array<number | null> = Array(values.length).fill(null);
    if (!Number.isInteger(period) || period < 1 || values.length <= period) return result;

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
        if (gain === 0 && loss === 0) return 50;
        if (loss === 0) return 100;
        if (gain === 0) return 0;
        return 100 - 100 / (1 + gain / loss);
    };
    result[period] = toRsi(averageGain, averageLoss);

    for (let index = period + 1; index < values.length; index += 1) {
        const change = values[index] - values[index - 1];
        averageGain = (averageGain * (period - 1) + Math.max(0, change)) / period;
        averageLoss = (averageLoss * (period - 1) + Math.max(0, -change)) / period;
        result[index] = toRsi(averageGain, averageLoss);
    }
    return result;
};

export function calculateConnorsRsiSeries(
    closes: number[],
    priceRsiPeriod = RISE_FALL_2_CONNORS_PRICE_RSI_PERIOD,
    streakRsiPeriod = RISE_FALL_2_CONNORS_STREAK_RSI_PERIOD,
    rankPeriod = RISE_FALL_2_CONNORS_RANK_PERIOD,
): Array<number | null> {
    if (![priceRsiPeriod, streakRsiPeriod, rankPeriod].every(period => Number.isInteger(period) && period > 0)) {
        return closes.map(() => null);
    }

    const streaks: number[] = [];
    for (let index = 0; index < closes.length; index += 1) {
        if (index === 0 || closes[index] === closes[index - 1]) {
            streaks.push(0);
        } else if (closes[index] > closes[index - 1]) {
            streaks.push(Math.max(0, streaks[index - 1]) + 1);
        } else {
            streaks.push(Math.min(0, streaks[index - 1]) - 1);
        }
    }
    const priceRsi = rsiSeries(closes, priceRsiPeriod);
    const streakRsi = rsiSeries(streaks, streakRsiPeriod);
    const onePeriodRoc = rocSeries(closes);

    return closes.map((_, index) => {
        const priceComponent = priceRsi[index];
        const streakComponent = streakRsi[index];
        const windowStart = index - rankPeriod + 1;
        if (
            priceComponent === null ||
            streakComponent === null ||
            windowStart < 0 ||
            onePeriodRoc.slice(windowStart, index + 1).some(value => value === null)
        ) return null;

        const window = onePeriodRoc.slice(windowStart, index + 1) as number[];
        const current = window[window.length - 1];
        const percentRank = (window.filter(value => value < current).length / rankPeriod) * 100;
        return (priceComponent + streakComponent + percentRank) / 3;
    });
}

export function evaluateRiseFallStrategy2Checks(values: {
    chaikinVolatility: number;
    kst: number;
    kstSignal: number;
    connorsRsi: number;
    macdHistogram: number;
    previousMacdHistogram: number;
}): {
    signal: RiseFallStrategy2Signal;
    riseChecks: RiseFallStrategy2Checks;
    fallChecks: RiseFallStrategy2Checks;
} {
    const riseChecks: RiseFallStrategy2Checks = {
        chaikinVolatility: values.chaikinVolatility > 0,
        kst: values.kst - values.kstSignal > RISE_FALL_2_KST_MIN_GAP,
        connorsRsi: values.connorsRsi > 50,
        macd: values.macdHistogram > 0 && values.macdHistogram > values.previousMacdHistogram,
    };
    const fallChecks: RiseFallStrategy2Checks = {
        chaikinVolatility: values.chaikinVolatility < 0,
        kst: values.kstSignal - values.kst > RISE_FALL_2_KST_MIN_GAP,
        connorsRsi: values.connorsRsi < 50,
        macd: values.macdHistogram < 0 && values.macdHistogram < values.previousMacdHistogram,
    };
    const allPass = (checks: RiseFallStrategy2Checks) => Object.values(checks).every(Boolean);
    const signal = allPass(riseChecks) ? 'RISE' : allPass(fallChecks) ? 'FALL' : 'WAIT';
    return { signal, riseChecks, fallChecks };
}

export function analyzeRiseFallStrategy2Candles({
    candles,
    expectedCandleTime,
}: {
    candles: unknown;
    expectedCandleTime: number;
}): RiseFallStrategy2Analysis {
    const isFiniteValue = (value: unknown) =>
        value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
    const normalized = (Array.isArray(candles) ? candles : [])
        .filter((candle): candle is Candle =>
            candle !== null &&
            typeof candle === 'object' &&
            isFiniteValue(candle.time) &&
            isFiniteValue(candle.open) &&
            isFiniteValue(candle.high) &&
            isFiniteValue(candle.low) &&
            isFiniteValue(candle.close)
        )
        .map(candle => ({
            time: Number(candle.time),
            open: Number(candle.open),
            high: Number(candle.high),
            low: Number(candle.low),
            close: Number(candle.close),
        }))
        .sort((left, right) => left.time - right.time);
    const current = normalized[normalized.length - 1];
    if (!current) return emptyAnalysis('waiting_for_candles');
    if (current.time !== expectedCandleTime) return emptyAnalysis('stale_candle', current.time);

    const closes = normalized.map(candle => candle.close);
    const chaikinSeries = calculateChaikinVolatilitySeries(normalized);
    const chaikin = chaikinSeries[chaikinSeries.length - 1] ?? null;
    const kstSeries = calculateKstSeries(closes);
    const kstPoint = kstSeries[kstSeries.length - 1] ?? null;
    const connorsSeries = calculateConnorsRsiSeries(closes);
    const connorsRsi = connorsSeries[connorsSeries.length - 1] ?? null;
    const macd = calculateMacdSeries(
        normalized,
        RISE_FALL_2_MACD_FAST_PERIOD,
        RISE_FALL_2_MACD_SLOW_PERIOD,
        RISE_FALL_2_MACD_SIGNAL_PERIOD,
    );
    const currentMacd = macd[macd.length - 1];
    const previousMacd = macd[macd.length - 2];
    if (
        chaikin === null ||
        !kstPoint ||
        connorsRsi === null ||
        !currentMacd ||
        !previousMacd
    ) return emptyAnalysis('indicators_warming', current.time);

    const { signal, riseChecks, fallChecks } = evaluateRiseFallStrategy2Checks({
        chaikinVolatility: chaikin,
        kst: kstPoint.value,
        kstSignal: kstPoint.signal,
        connorsRsi,
        macdHistogram: currentMacd.histogram,
        previousMacdHistogram: previousMacd.histogram,
    });
    return {
        candleTime: current.time,
        chaikinVolatility: chaikin,
        kst: kstPoint.value,
        kstSignal: kstPoint.signal,
        kstGap: kstPoint.value - kstPoint.signal,
        connorsRsi,
        macdHistogram: currentMacd.histogram,
        previousMacdHistogram: previousMacd.histogram,
        riseChecks,
        fallChecks,
        signal,
        reason: signal === 'RISE' ? 'ready_rise' : signal === 'FALL' ? 'ready_fall' : 'conditions_not_met',
    };
}
