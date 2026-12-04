import { bollingerSnapshot, macdSnapshot, rsiSnapshot } from '@/external/indicators';

export type EvenOddStrategy2Side = 'EVEN' | 'ODD';
export type EvenOddStrategy2RsiZone = '45-55' | '60-70' | '30-40' | null;
export type EvenOddStrategy2Parity = 'EVEN' | 'ODD';

export interface EvenOddStrategy2ParityState {
    parity: EvenOddStrategy2Parity | null;
    count: number;
}

export const getEvenOddStrategy2RsiZone = (rsi: number): EvenOddStrategy2RsiZone =>
    rsi >= 45 && rsi <= 55 ? '45-55'
        : rsi >= 60 && rsi <= 70 ? '60-70'
            : rsi >= 30 && rsi <= 40 ? '30-40'
                : null;

export const getEvenOddStrategy2RunCap = (zone: EvenOddStrategy2RsiZone) =>
    zone === '45-55' ? 10 : zone ? 5 : 0;

export const isEvenOddStrategy2RsiAllowed = (
    zone: EvenOddStrategy2RsiZone,
    side: EvenOddStrategy2Side,
) => zone === '45-55' || (side === 'EVEN' ? zone === '60-70' : zone === '30-40');

export const advanceEvenOddStrategy2ParityPattern = (
    side: EvenOddStrategy2Side,
    digit: number,
    previous: EvenOddStrategy2ParityState,
): { state: EvenOddStrategy2ParityState; ready: boolean } => {
    if (!Number.isInteger(digit) || digit < 0 || digit > 9) {
        return { state: { parity: null, count: 0 }, ready: false };
    }
    const parity = digit % 2 === 0 ? 'EVEN' : 'ODD';
    const opposite = side === 'EVEN' ? 'ODD' : 'EVEN';
    if (parity === opposite) {
        return {
            state: {
                parity: opposite,
                count: previous.parity === opposite ? previous.count + 1 : 1,
            },
            ready: false,
        };
    }
    if (parity === side) {
        return {
            state: { parity: null, count: 0 },
            ready: previous.parity === opposite && previous.count >= 2,
        };
    }
    return { state: { parity: null, count: 0 }, ready: false };
};

export interface EvenOddStrategy2Analysis {
    candleTime: number | null;
    candleOpen: number | null;
    candleClose: number | null;
    bollingerMiddle: number | null;
    bollingerUpper: number | null;
    bollingerLower: number | null;
    bollingerWidth: number | null;
    medianBollingerWidth: number | null;
    bandIsSlender: boolean;
    priceVsMiddle: 'ABOVE' | 'BELOW' | 'AT' | 'WAITING';
    rsi: number | null;
    rsiZone: EvenOddStrategy2RsiZone;
    rsiAllowsEven: boolean;
    rsiAllowsOdd: boolean;
    runCap: number;
    macdHistogram: number | null;
    macdTrend: 'RISING' | 'FALLING' | 'FLAT' | 'WAITING';
    evenConditions: boolean;
    oddConditions: boolean;
    setupSignal: EvenOddStrategy2Side | 'WAIT';
    signal: EvenOddStrategy2Side | 'WAIT';
    reason:
        | 'waiting_for_candles'
        | 'stale_candle'
        | 'bandwidth_not_slender'
        | 'rsi_out_of_range'
        | 'indicator_conditions_not_met'
        | 'ready_even'
        | 'ready_odd';
}

const emptyAnalysis = (
    reason: EvenOddStrategy2Analysis['reason'],
    candleTime: number | null = null,
): EvenOddStrategy2Analysis => ({
    candleTime,
    candleOpen: null,
    candleClose: null,
    bollingerMiddle: null,
    bollingerUpper: null,
    bollingerLower: null,
    bollingerWidth: null,
    medianBollingerWidth: null,
    bandIsSlender: false,
    priceVsMiddle: 'WAITING',
    rsi: null,
    rsiZone: null,
    rsiAllowsEven: false,
    rsiAllowsOdd: false,
    runCap: 0,
    macdHistogram: null,
    macdTrend: 'WAITING',
    evenConditions: false,
    oddConditions: false,
    setupSignal: 'WAIT',
    signal: 'WAIT',
    reason,
});

const finite = (value: unknown): number | null => {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

const candleTimeOf = (candle: any) => finite(candle?.open_time ?? candle?.time ?? candle?.epoch);

const median = (values: number[]) => {
    const sorted = [...values].sort((left, right) => left - right);
    if (!sorted.length) return null;
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2
        ? sorted[middle]
        : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * Provisional, explicit interpretation of Strategy 2:
 * - “slender” means current normalized Bollinger width is no greater than the
 *   median width of the preceding 20 one-minute candles.
 * - Dark-green/dark-red MACD histogram states are approximated as positive and
 *   rising for EVEN, and negative and falling for ODD.
 */
export const analyzeEvenOddStrategy2Candles = ({
    candles,
    expectedCandleTime,
}: {
    candles: unknown;
    expectedCandleTime: number;
}): EvenOddStrategy2Analysis => {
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
        .sort((left, right) => Number(left.time) - Number(right.time)) as Array<{
            time: number;
            open: number;
            high: number;
            low: number;
            close: number;
        }>;

    const current = normalized[normalized.length - 1];
    if (!current) return emptyAnalysis('waiting_for_candles');
    if (current.time !== expectedCandleTime) {
        return emptyAnalysis('stale_candle', current.time);
    }

    // Twenty prior widths each need their own 20-candle Bollinger window.
    if (normalized.length < 40) return emptyAnalysis('waiting_for_candles', current.time);

    const closes = normalized.map(candle => candle.close);
    const bollingerConfig = { periods: 20, stdDevUp: 2, stdDevDown: 2, pipSize: 10 };
    const currentBands = bollingerSnapshot(closes, bollingerConfig);
    const priorWidths: number[] = [];
    for (let endIndex = closes.length - 21; endIndex < closes.length - 1; endIndex += 1) {
        const bands = bollingerSnapshot(closes.slice(0, endIndex + 1), bollingerConfig);
        if (Number.isFinite(bands?.width)) priorWidths.push(Number(bands.width));
    }
    const medianWidth = median(priorWidths);
    const currentWidth = finite(currentBands?.width);
    const rsi = rsiSnapshot(closes, { periods: 14, pipSize: 2 });
    const currentMacd = macdSnapshot(closes, {
        fastEmaPeriod: 12,
        slowEmaPeriod: 26,
        signalEmaPeriod: 9,
        pipSize: 12,
    });
    const previousMacd = macdSnapshot(closes.slice(0, -1), {
        fastEmaPeriod: 12,
        slowEmaPeriod: 26,
        signalEmaPeriod: 9,
        pipSize: 12,
    });

    if (
        !currentBands ||
        priorWidths.length !== 20 ||
        medianWidth === null ||
        currentWidth === null ||
        rsi === null ||
        !currentMacd ||
        !previousMacd ||
        !Number.isFinite(currentMacd.histogram) ||
        !Number.isFinite(previousMacd.histogram)
    ) {
        return emptyAnalysis('waiting_for_candles', current.time);
    }

    const rsiZone = getEvenOddStrategy2RsiZone(rsi);
    const rsiAllowsEven = isEvenOddStrategy2RsiAllowed(rsiZone, 'EVEN');
    const rsiAllowsOdd = isEvenOddStrategy2RsiAllowed(rsiZone, 'ODD');
    const runCap = getEvenOddStrategy2RunCap(rsiZone);
    const bandIsSlender = currentWidth <= medianWidth;
    const priceVsMiddle =
        current.close > currentBands.middle ? 'ABOVE'
            : current.close < currentBands.middle ? 'BELOW'
                : 'AT';
    const macdTrend =
        currentMacd.histogram > previousMacd.histogram ? 'RISING'
            : currentMacd.histogram < previousMacd.histogram ? 'FALLING'
                : 'FLAT';
    const evenConditions =
        bandIsSlender &&
        priceVsMiddle === 'ABOVE' &&
        currentMacd.histogram > 0 &&
        macdTrend === 'RISING' &&
        rsiAllowsEven;
    const oddConditions =
        bandIsSlender &&
        priceVsMiddle === 'BELOW' &&
        currentMacd.histogram < 0 &&
        macdTrend === 'FALLING' &&
        rsiAllowsOdd;
    const setupSignal = evenConditions ? 'EVEN' : oddConditions ? 'ODD' : 'WAIT';
    const reason: EvenOddStrategy2Analysis['reason'] =
        evenConditions ? 'ready_even'
            : oddConditions ? 'ready_odd'
                : !bandIsSlender ? 'bandwidth_not_slender'
                    : !rsiZone ? 'rsi_out_of_range'
                        : 'indicator_conditions_not_met';

    return {
        candleTime: current.time,
        candleOpen: current.open,
        candleClose: current.close,
        bollingerMiddle: currentBands.middle,
        bollingerUpper: currentBands.upper,
        bollingerLower: currentBands.lower,
        bollingerWidth: currentWidth,
        medianBollingerWidth: medianWidth,
        bandIsSlender,
        priceVsMiddle,
        rsi,
        rsiZone,
        rsiAllowsEven,
        rsiAllowsOdd,
        runCap,
        macdHistogram: currentMacd.histogram,
        macdTrend,
        evenConditions,
        oddConditions,
        setupSignal,
        signal: setupSignal,
        reason,
    };
};

export const hasStrongEvenOddStrategy2Signal = (
    analysis: EvenOddStrategy2Analysis,
): analysis is EvenOddStrategy2Analysis & { signal: EvenOddStrategy2Side } =>
    (analysis.signal === 'EVEN' && analysis.setupSignal === 'EVEN' && analysis.evenConditions) ||
    (analysis.signal === 'ODD' && analysis.setupSignal === 'ODD' && analysis.oddConditions);

