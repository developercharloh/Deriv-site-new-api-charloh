import type { Candle } from '../matches-signal-strategy';
import {
    calculateChaikinVolatilitySeries,
    calculateConnorsRsiSeries,
    calculateKstSeries,
    evaluateRiseFallStrategy2Checks,
    RISE_FALL_2_KST_MIN_GAP,
} from '../rise-fall-strategy-2';

const candle = (index: number, close: number, range = 1): Candle => ({
    time: index * 60,
    open: close - range / 2,
    high: close + range / 2,
    low: close - range / 2,
    close,
});

describe('Rise/Fall Strategy 2 calculations', () => {
    it('requires all four directional checks for a signal', () => {
        const rise = evaluateRiseFallStrategy2Checks({
            chaikinVolatility: 2,
            kst: 8.5,
            kstSignal: 4,
            connorsRsi: 68,
            macdHistogram: 0.5,
            previousMacdHistogram: 0.2,
        });
        expect(rise.signal).toBe('RISE');
        expect(Object.values(rise.riseChecks).every(Boolean)).toBe(true);

        const fall = evaluateRiseFallStrategy2Checks({
            chaikinVolatility: -2,
            kst: 1,
            kstSignal: 6,
            connorsRsi: 35,
            macdHistogram: -0.5,
            previousMacdHistogram: -0.2,
        });
        expect(fall.signal).toBe('FALL');
        expect(Object.values(fall.fallChecks).every(Boolean)).toBe(true);

        expect(evaluateRiseFallStrategy2Checks({
            chaikinVolatility: 2,
            kst: 8,
            kstSignal: 4,
            connorsRsi: 68,
            macdHistogram: 0.5,
            previousMacdHistogram: 0.2,
        }).signal).toBe('WAIT');
        expect(RISE_FALL_2_KST_MIN_GAP).toBe(4);
    });

    it('rejects histogram bars that are faded rather than dark', () => {
        const rise = evaluateRiseFallStrategy2Checks({
            chaikinVolatility: 2,
            kst: 10,
            kstSignal: 5,
            connorsRsi: 65,
            macdHistogram: 0.2,
            previousMacdHistogram: 0.5,
        });
        expect(rise.riseChecks.macd).toBe(false);
        expect(rise.signal).toBe('WAIT');

        const fall = evaluateRiseFallStrategy2Checks({
            chaikinVolatility: -2,
            kst: 1,
            kstSignal: 6,
            connorsRsi: 35,
            macdHistogram: -0.2,
            previousMacdHistogram: -0.5,
        });
        expect(fall.fallChecks.macd).toBe(false);
        expect(fall.signal).toBe('WAIT');
    });

    it('calculates Chaikin Volatility and KST without fabricated warm-up values', () => {
        const candles = Array.from({ length: 80 }, (_, index) =>
            candle(index, 100 + index * 0.25, 1 + index * 0.02));
        const chaikin = calculateChaikinVolatilitySeries(candles);
        const kst = calculateKstSeries(candles.map(item => item.close));

        expect(chaikin.slice(0, 20).every(value => value === null)).toBe(true);
        expect(chaikin[chaikin.length - 1]).toEqual(expect.any(Number));
        expect(kst.slice(0, 50).every(value => value === null)).toBe(true);
        expect(kst[kst.length - 1]).toEqual({
            value: expect.any(Number),
            signal: expect.any(Number),
        });
    });

    it('calculates Connors RSI only after the requested rank history is available', () => {
        const closes = Array.from({ length: 110 }, (_, index) => 100 + index);
        const values = calculateConnorsRsiSeries(closes, 2, 3, 100);

        expect(values.slice(0, 100).every(value => value === null)).toBe(true);
        expect(values[values.length - 1]).toEqual(expect.any(Number));
        expect(values[values.length - 1]!).toBeGreaterThan(50);
    });
});
