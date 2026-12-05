export const EVEN_ODD_STRATEGY_4_CANDLE_SECONDS = 60;
export const EVEN_ODD_STRATEGY_4_HISTORY_COUNT = 120;
export const EVEN_ODD_STRATEGY_4_DEMA_PERIOD = 9;
export const EVEN_ODD_STRATEGY_4_COPPOCK_WMA_PERIOD = 10;
export const EVEN_ODD_STRATEGY_4_COPPOCK_LONG_ROC = 14;
export const EVEN_ODD_STRATEGY_4_COPPOCK_SHORT_ROC = 11;
export const EVEN_ODD_STRATEGY_4_MASS_INDEX_EMA_PERIOD = 10;
export const EVEN_ODD_STRATEGY_4_MASS_INDEX_SUM_PERIOD = 25;

export type EvenOddStrategy4Side = 'EVEN' | 'ODD';
export type EvenOddStrategy4Direction = 'RISING' | 'FALLING' | 'FLAT' | 'WAITING';
export type EvenOddStrategy4CandleColor = 'GREEN' | 'RED' | 'NEUTRAL' | 'WAITING';

export interface EvenOddStrategy4Candle {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
}

export interface EvenOddStrategy4Analysis {
    candleTime: number | null;
    candleCount: number;
    candleOpen: number | null;
    candleHigh: number | null;
    candleLow: number | null;
    candleClose: number | null;
    candleColor: EvenOddStrategy4CandleColor;
    dema: number | null;
    demaTouchesCandle: boolean;
    coppock: number | null;
    coppockDirection: EvenOddStrategy4Direction;
    massIndex: number | null;
    massIndexDirection: EvenOddStrategy4Direction;
    evenConditions: boolean;
    oddConditions: boolean;
    signal: EvenOddStrategy4Side | 'WAIT';
    reason:
        | 'waiting_for_candles'
        | 'stale_candle'
        | 'neutral_candle'
        | 'dema_not_touching_candle'
        | 'indicator_directions_not_aligned'
        | 'ready_even'
        | 'ready_odd';
}

const finite = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

const candleTimeOf = (candle: any) => finite(candle?.open_time ?? candle?.time ?? candle?.epoch);

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

const emaSeries = (values: Array<number | null>, period: number): Array<number | null> => {
    const output: Array<number | null> = Array(values.length).fill(null);
    const alpha = 2 / (period + 1);
    let seed: number[] = [];
    let previous: number | null = null;

    for (let index = 0; index < values.length; index += 1) {
        const value = values[index];
        if (value === null || !Number.isFinite(value)) {
            seed = [];
            previous = null;
            continue;
        }
        if (previous === null) {
            seed.push(value);
            if (seed.length === period) {
                previous = mean(seed);
                output[index] = previous;
            }
            continue;
        }
        previous += alpha * (value - previous);
        output[index] = previous;
    }

    return output;
};

const weightedMovingAverageSeries = (values: Array<number | null>, period: number) => {
    const output: Array<number | null> = Array(values.length).fill(null);
    const denominator = (period * (period + 1)) / 2;
    for (let index = period - 1; index < values.length; index += 1) {
        const window = values.slice(index - period + 1, index + 1);
        if (window.some(value => value === null || !Number.isFinite(value))) continue;
        output[index] = (window as number[]).reduce(
            (sum, value, offset) => sum + value * (offset + 1),
            0,
        ) / denominator;
    }
    return output;
};

const addSeries = (left: Array<number | null>, right: Array<number | null>) =>
    left.map((value, index) =>
        value === null || right[index] === null ? null : value + Number(right[index]),
    );

const getRocSeries = (closes: number[], period: number): Array<number | null> =>
    closes.map((close, index) => {
        const previous = closes[index - period];
        return index >= period && previous !== 0 ? ((close / previous) - 1) * 100 : null;
    });

const getRollingSumSeries = (values: Array<number | null>, period: number) => {
    const output: Array<number | null> = Array(values.length).fill(null);
    for (let index = period - 1; index < values.length; index += 1) {
        const window = values.slice(index - period + 1, index + 1);
        if (window.some(value => value === null || !Number.isFinite(value))) continue;
        output[index] = (window as number[]).reduce((sum, value) => sum + value, 0);
    }
    return output;
};

const lastTwo = (values: Array<number | null>): [number | null, number | null] => {
    const valid = values.filter((value): value is number => value !== null && Number.isFinite(value));
    if (valid.length < 2) return [null, null];
    return [valid[valid.length - 1], valid[valid.length - 2]];
};

const getDirection = (current: number | null, previous: number | null): EvenOddStrategy4Direction => {
    if (current === null || previous === null) return 'WAITING';
    return current > previous ? 'RISING' : current < previous ? 'FALLING' : 'FLAT';
};

const emptyAnalysis = (
    reason: EvenOddStrategy4Analysis['reason'],
    candleCount = 0,
    candleTime: number | null = null,
): EvenOddStrategy4Analysis => ({
    candleTime,
    candleCount,
    candleOpen: null,
    candleHigh: null,
    candleLow: null,
    candleClose: null,
    candleColor: 'WAITING',
    dema: null,
    demaTouchesCandle: false,
    coppock: null,
    coppockDirection: 'WAITING',
    massIndex: null,
    massIndexDirection: 'WAITING',
    evenConditions: false,
    oddConditions: false,
    signal: 'WAIT',
    reason,
});

export const analyzeEvenOddStrategy4Candles = ({
    candles,
    expectedCandleTime,
}: {
    candles: unknown;
    expectedCandleTime: number;
}): EvenOddStrategy4Analysis => {
    const normalized = (Array.isArray(candles) ? candles : [])
        .map((candle: any) => ({
            time: candleTimeOf(candle),
            open: finite(candle?.open),
            high: finite(candle?.high),
            low: finite(candle?.low),
            close: finite(candle?.close),
        }))
        .filter(candle =>
            candle.time !== null &&
            candle.open !== null &&
            candle.high !== null &&
            candle.low !== null &&
            candle.close !== null
        )
        .sort((left, right) => Number(left.time) - Number(right.time)) as EvenOddStrategy4Candle[];

    const current = normalized[normalized.length - 1];
    if (!current) return emptyAnalysis('waiting_for_candles');
    if (current.time !== expectedCandleTime) {
        return emptyAnalysis('stale_candle', normalized.length, current.time);
    }

    const closes = normalized.map(candle => candle.close);
    const demaEma = emaSeries(closes, EVEN_ODD_STRATEGY_4_DEMA_PERIOD);
    const demaEmaOfEma = emaSeries(demaEma, EVEN_ODD_STRATEGY_4_DEMA_PERIOD);
    const demaSeries = demaEma.map((value, index) =>
        value === null || demaEmaOfEma[index] === null
            ? null
            : (2 * value) - Number(demaEmaOfEma[index]),
    );

    const coppockRoc = addSeries(
        getRocSeries(closes, EVEN_ODD_STRATEGY_4_COPPOCK_LONG_ROC),
        getRocSeries(closes, EVEN_ODD_STRATEGY_4_COPPOCK_SHORT_ROC),
    );
    const coppockSeries = weightedMovingAverageSeries(
        coppockRoc,
        EVEN_ODD_STRATEGY_4_COPPOCK_WMA_PERIOD,
    );

    const ranges = normalized.map(candle => candle.high - candle.low);
    const massSingleEma = emaSeries(ranges, EVEN_ODD_STRATEGY_4_MASS_INDEX_EMA_PERIOD);
    const massDoubleEma = emaSeries(massSingleEma, EVEN_ODD_STRATEGY_4_MASS_INDEX_EMA_PERIOD);
    const massRatios = massSingleEma.map((value, index) =>
        value === null || massDoubleEma[index] === null || massDoubleEma[index] === 0
            ? null
            : value / Number(massDoubleEma[index]),
    );
    const massIndexSeries = getRollingSumSeries(
        massRatios,
        EVEN_ODD_STRATEGY_4_MASS_INDEX_SUM_PERIOD,
    );

    const [dema] = lastTwo(demaSeries);
    const [coppock, previousCoppock] = lastTwo(coppockSeries);
    const [massIndex, previousMassIndex] = lastTwo(massIndexSeries);
    if (dema === null || coppock === null || massIndex === null ||
        previousCoppock === null || previousMassIndex === null) {
        return emptyAnalysis('waiting_for_candles', normalized.length, current.time);
    }

    const candleColor: EvenOddStrategy4CandleColor = current.close > current.open
        ? 'GREEN'
        : current.close < current.open ? 'RED' : 'NEUTRAL';
    const demaTouchesCandle = current.low <= dema && dema <= current.high;
    const coppockDirection = getDirection(coppock, previousCoppock);
    const massIndexDirection = getDirection(massIndex, previousMassIndex);
    const directionsUsable = coppockDirection !== 'FLAT' &&
        coppockDirection !== 'WAITING' &&
        massIndexDirection !== 'FLAT' &&
        massIndexDirection !== 'WAITING';
    const directionsMatch = directionsUsable && coppockDirection === massIndexDirection;
    const directionsOppose = directionsUsable && coppockDirection !== massIndexDirection;
    const evenConditions = candleColor === 'RED' && demaTouchesCandle && directionsMatch;
    const oddConditions = candleColor === 'GREEN' && demaTouchesCandle && directionsOppose;
    const signal = evenConditions ? 'EVEN' : oddConditions ? 'ODD' : 'WAIT';
    const reason: EvenOddStrategy4Analysis['reason'] = signal === 'EVEN'
        ? 'ready_even'
        : signal === 'ODD'
            ? 'ready_odd'
            : candleColor === 'NEUTRAL'
                ? 'neutral_candle'
                : !demaTouchesCandle
                    ? 'dema_not_touching_candle'
                    : 'indicator_directions_not_aligned';

    return {
        candleTime: current.time,
        candleCount: normalized.length,
        candleOpen: current.open,
        candleHigh: current.high,
        candleLow: current.low,
        candleClose: current.close,
        candleColor,
        dema,
        demaTouchesCandle,
        coppock,
        coppockDirection,
        massIndex,
        massIndexDirection,
        evenConditions,
        oddConditions,
        signal,
        reason,
    };
};

export const hasStrongEvenOddStrategy4Signal = (
    analysis: EvenOddStrategy4Analysis,
): analysis is EvenOddStrategy4Analysis & { signal: EvenOddStrategy4Side } =>
    (analysis.signal === 'EVEN' && analysis.reason === 'ready_even' && analysis.evenConditions) ||
    (analysis.signal === 'ODD' && analysis.reason === 'ready_odd' && analysis.oddConditions);
