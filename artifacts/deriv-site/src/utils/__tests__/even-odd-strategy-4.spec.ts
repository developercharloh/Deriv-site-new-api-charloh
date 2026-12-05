import {
    analyzeEvenOddStrategy4Candles,
    hasStrongEvenOddStrategy4Signal,
    type EvenOddStrategy4Analysis,
    type EvenOddStrategy4Side,
} from '../even-odd-strategy-4';

const makeCandles = ({
    drift,
    acceleration,
    amplitude,
    phase,
    rangeDrift,
    side,
}: {
    drift: number;
    acceleration: number;
    amplitude: number;
    phase: number;
    rangeDrift: number;
    side: EvenOddStrategy4Side;
}) => {
    const candles = [];
    let close = 100;
    for (let index = 0; index < 90; index += 1) {
        const move = drift + acceleration * index + amplitude * Math.sin(index * 1.7 + phase);
        close += move;
        const open = index === 89
            ? side === 'EVEN' ? close + 0.02 : close - 0.02
            : close - move;
        const range = Math.max(0.02, 0.4 + rangeDrift * index);
        const pad = range / 2;
        candles.push({
            time: index * 60,
            open,
            high: Math.max(open, close) + pad,
            low: Math.min(open, close) - pad,
            close,
        });
    }
    return candles;
};

const findSignal = (side: EvenOddStrategy4Side): EvenOddStrategy4Analysis | null => {
    for (const drift of [-0.08, -0.03, 0.03, 0.08]) {
        for (const acceleration of [-0.003, -0.001, 0.001, 0.003]) {
            for (const amplitude of [0.01, 0.04, 0.08]) {
                for (const phase of [0, 0.7, 1.4, 2.1, 2.8, 3.5]) {
                    for (const rangeDrift of [-0.003, -0.001, 0.001, 0.003]) {
                        const candles = makeCandles({
                            drift,
                            acceleration,
                            amplitude,
                            phase,
                            rangeDrift,
                            side,
                        });
                        const analysis = analyzeEvenOddStrategy4Candles({
                            candles,
                            expectedCandleTime: candles[candles.length - 1].time,
                        });
                        if (analysis.signal === side) return analysis;
                    }
                }
            }
        }
    }
    return null;
};

describe('Even/Odd Strategy 4 indicator analysis', () => {
    it('waits for enough candles to compute the full indicator windows', () => {
        const analysis = analyzeEvenOddStrategy4Candles({
            candles: makeCandles({
                drift: 0.03,
                acceleration: 0,
                amplitude: 0.02,
                phase: 0,
                rangeDrift: 0,
                side: 'EVEN',
            }).slice(0, 43),
            expectedCandleTime: 42 * 60,
        });

        expect(analysis.reason).toBe('waiting_for_candles');
        expect(analysis.signal).toBe('WAIT');
    });

    it('rejects a candle history that is not current', () => {
        const candles = makeCandles({
            drift: 0.03,
            acceleration: 0,
            amplitude: 0.02,
            phase: 0,
            rangeDrift: 0,
            side: 'EVEN',
        });
        const analysis = analyzeEvenOddStrategy4Candles({
            candles,
            expectedCandleTime: candles[candles.length - 1].time + 60,
        });

        expect(analysis.reason).toBe('stale_candle');
        expect(analysis.signal).toBe('WAIT');
    });

    it('finds red/same-direction EVEN setups and green/opposite-direction ODD setups', () => {
        const even = findSignal('EVEN');
        const odd = findSignal('ODD');

        expect(even).not.toBeNull();
        expect(even?.candleColor).toBe('RED');
        expect(even?.demaTouchesCandle).toBe(true);
        expect(even?.coppockDirection).toBe(even?.massIndexDirection);
        expect(hasStrongEvenOddStrategy4Signal(even!)).toBe(true);

        expect(odd).not.toBeNull();
        expect(odd?.candleColor).toBe('GREEN');
        expect(odd?.demaTouchesCandle).toBe(true);
        expect(odd?.coppockDirection).not.toBe(odd?.massIndexDirection);
        expect(hasStrongEvenOddStrategy4Signal(odd!)).toBe(true);
    });

    it('does not count a flat forming candle as either parity setup', () => {
        const candles = makeCandles({
            drift: 0.03,
            acceleration: 0,
            amplitude: 0.02,
            phase: 0,
            rangeDrift: 0,
            side: 'EVEN',
        });
        const current = candles[candles.length - 1];
        current.close = current.open;
        current.high = Math.max(current.high, current.close);
        current.low = Math.min(current.low, current.close);

        const analysis = analyzeEvenOddStrategy4Candles({
            candles,
            expectedCandleTime: current.time,
        });

        expect(analysis.candleColor).toBe('NEUTRAL');
        expect(analysis.reason).toBe('neutral_candle');
        expect(analysis.signal).toBe('WAIT');
    });
});
