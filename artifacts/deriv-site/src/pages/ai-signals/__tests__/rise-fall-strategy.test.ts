import {
    calculateAdvanceDeclineSeries,
    evaluateRiseFallChecks,
    RISE_FALL_AD_LENGTH,
    shouldRetainRiseFallSignal,
} from '../rise-fall-strategy';
import type { Candle } from '../matches-signal-strategy';
import {
    DERIV_CONTINUOUS_VOLATILITIES,
    DERIV_STANDARD_VOLATILITIES,
    DERIV_VOLATILITIES,
} from '@/utils/deriv-volatilities';

const candle = (time: number, open: number, close: number): Candle => ({
    time,
    open,
    high: Math.max(open, close) + 0.1,
    low: Math.min(open, close) - 0.1,
    close,
});

describe('Rise/Fall Strategy 1', () => {
    it('covers all continuous and standard volatility indices', () => {
        expect(DERIV_VOLATILITIES.map(symbol => symbol.code)).toEqual([
            '1HZ10V',
            '1HZ15V',
            '1HZ25V',
            '1HZ30V',
            '1HZ50V',
            '1HZ75V',
            '1HZ90V',
            '1HZ100V',
            'R_10',
            'R_25',
            'R_50',
            'R_75',
            'R_100',
        ]);
        expect(DERIV_CONTINUOUS_VOLATILITIES.every(symbol => symbol.tickEvery === 1)).toBe(true);
        expect(DERIV_STANDARD_VOLATILITIES.every(symbol => symbol.tickEvery === 2)).toBe(true);
    });

    it('matches TradingView Advance/Decline over the default 10-candle window', () => {
        const candles = [
            candle(0, 1, 2),
            candle(60, 2, 1),
            candle(120, 1, 2),
            candle(180, 2, 2),
            candle(240, 2, 3),
            candle(300, 3, 4),
            candle(360, 4, 3),
            candle(420, 3, 4),
            candle(480, 4, 5),
            candle(540, 5, 6),
        ];
        const values = calculateAdvanceDeclineSeries(candles);

        expect(RISE_FALL_AD_LENGTH).toBe(10);
        expect(values.slice(0, 9)).toEqual(Array(9).fill(null));
        // Seven advancing candles divided by two declining candles; flats count as neither.
        expect(values[9]).toBe(3.5);
    });

    it('returns the advancing-candle count when the window has no declines', () => {
        const candles = Array.from({ length: 10 }, (_, index) =>
            candle(index * 60, index + 1, index === 4 ? index + 1 : index + 2));

        expect(calculateAdvanceDeclineSeries(candles).at(-1)).toBe(9);
    });

    it('uses the requested rolling length and handles invalid lengths explicitly', () => {
        const candles = [
            candle(0, 1, 2),
            candle(60, 2, 1),
            candle(120, 1, 2),
        ];

        expect(calculateAdvanceDeclineSeries(candles, 2)).toEqual([null, 1, 1]);
        expect(calculateAdvanceDeclineSeries(candles, 0)).toEqual([null, null, null]);
    });

    it('emits Rise or Fall only when all five directional checks pass', () => {
        const rise = evaluateRiseFallChecks({
            close: 10,
            hma: 9,
            stochRsiK: 80,
            stochRsiD: 40,
            aroonUp: 80,
            aroonDown: 20,
            advanceDecline: 2.5,
            macdHistogram: 0.5,
            previousMacdHistogram: 0.2,
        });
        expect(rise.signal).toBe('RISE');
        expect(Object.values(rise.riseChecks).every(Boolean)).toBe(true);

        const fall = evaluateRiseFallChecks({
            close: 9,
            hma: 10,
            stochRsiK: 20,
            stochRsiD: 60,
            aroonUp: 20,
            aroonDown: 80,
            advanceDecline: 1.5,
            macdHistogram: -0.5,
            previousMacdHistogram: -0.2,
        });
        expect(fall.signal).toBe('FALL');
        expect(Object.values(fall.fallChecks).every(Boolean)).toBe(true);

        expect(evaluateRiseFallChecks({
            close: 10,
            hma: 9,
            stochRsiK: 80,
            stochRsiD: 40,
            aroonUp: 80,
            aroonDown: 20,
            advanceDecline: 2,
            macdHistogram: 0.5,
            previousMacdHistogram: 0.2,
        }).signal).toBe('WAIT');
    });

    it('rejects faded blue and faded red MACD histogram bars', () => {
        const fadedBlue = evaluateRiseFallChecks({
            close: 10,
            hma: 9,
            stochRsiK: 80,
            stochRsiD: 40,
            aroonUp: 80,
            aroonDown: 20,
            advanceDecline: 2.5,
            macdHistogram: 0.2,
            previousMacdHistogram: 0.5,
        });
        expect(fadedBlue.riseChecks.macd).toBe(false);
        expect(fadedBlue.signal).toBe('WAIT');

        const fadedRed = evaluateRiseFallChecks({
            close: 9,
            hma: 10,
            stochRsiK: 20,
            stochRsiD: 60,
            aroonUp: 20,
            aroonDown: 80,
            advanceDecline: 1.5,
            macdHistogram: -0.2,
            previousMacdHistogram: -0.5,
        });
        expect(fadedRed.fallChecks.macd).toBe(false);
        expect(fadedRed.signal).toBe('WAIT');
    });

    it('keeps a signal locked only while its live source candle remains current', () => {
        expect(shouldRetainRiseFallSignal({
            signalCandleTime: 120,
            currentCandleTime: 120,
            feedFresh: true,
        })).toBe(true);
        expect(shouldRetainRiseFallSignal({
            signalCandleTime: 120,
            currentCandleTime: 180,
            feedFresh: true,
        })).toBe(false);
        expect(shouldRetainRiseFallSignal({
            signalCandleTime: 120,
            currentCandleTime: 120,
            feedFresh: false,
        })).toBe(false);
    });
});
