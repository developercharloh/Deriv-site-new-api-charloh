import {
    evaluateRiseFallEntryPattern,
    RiseFallEntryGate,
    type RiseFallEntryCandle,
} from '../rise-fall-signals-entry';

const candlesFor = (pattern: string, currentTime = 300): RiseFallEntryCandle[] => [
    ...[...pattern].map((color, index) => ({
        time: 60 + index * 60,
        open: color === 'R' ? 10 + index : 10 + index,
        close: color === 'R' ? 11 + index : 9 + index,
    })),
    { time: currentTime, open: 10, close: 10.1 },
];

describe('Rise/Fall Signals V1 entry pattern', () => {
    it('accepts FFFR for a locked Rise signal after the current minute starts', () => {
        const result = evaluateRiseFallEntryPattern({
            candles: candlesFor('FFFR'),
            side: 'RISE',
            expectedCurrentCandleTime: 300,
        });

        expect(result).toMatchObject({
            side: 'RISE',
            pattern: 'FFFR',
            triggerCandleTime: 240,
            matches: true,
            reason: 'ready',
        });
    });

    it('accepts RRRF for a locked Fall signal', () => {
        const result = evaluateRiseFallEntryPattern({
            candles: candlesFor('RRRF'),
            side: 'FALL',
            expectedCurrentCandleTime: 300,
        });

        expect(result).toMatchObject({
            side: 'FALL',
            pattern: 'RRRF',
            triggerCandleTime: 240,
            matches: true,
        });
    });

    it('does not count the forming candle or accept a wrong or nonconsecutive pattern', () => {
        expect(evaluateRiseFallEntryPattern({
            candles: candlesFor('FFRR'),
            side: 'RISE',
            expectedCurrentCandleTime: 300,
        }).reason).toBe('pattern_mismatch');
        expect(evaluateRiseFallEntryPattern({
            candles: candlesFor('FFFR').map((candle, index) =>
                index === 2 ? { ...candle, time: candle.time + 30 } : candle
            ),
            side: 'RISE',
            expectedCurrentCandleTime: 300,
        }).reason).toBe('candle_gap');
        expect(evaluateRiseFallEntryPattern({
            candles: candlesFor('FFFR').map((candle, index) =>
                index === 1 ? { ...candle, close: candle.open } : candle
            ),
            side: 'RISE',
            expectedCurrentCandleTime: 300,
        }).reason).toBe('flat_candle');
    });

    it('requires the live minute candle and valid history before evaluating', () => {
        const candles = candlesFor('FFFR');
        const threeClosedBarsAndCurrent = [candles[0], candles[1], candles[2], candles[4]];
        expect(evaluateRiseFallEntryPattern({
            candles: candles.slice(0, -1),
            side: 'RISE',
            expectedCurrentCandleTime: 300,
        }).reason).toBe('missing_current_candle');
        expect(evaluateRiseFallEntryPattern({
            candles: threeClosedBarsAndCurrent,
            side: 'RISE',
            expectedCurrentCandleTime: 300,
        }).reason).toBe('insufficient_history');
        expect(evaluateRiseFallEntryPattern({
            candles,
            side: 'WAIT',
            expectedCurrentCandleTime: 300,
        }).reason).toBe('invalid_side');
    });

    it('consumes each matching fourth candle once per market', () => {
        const analysis = evaluateRiseFallEntryPattern({
            candles: candlesFor('FFFR'),
            side: 'RISE',
            expectedCurrentCandleTime: 300,
        });
        const gate = new RiseFallEntryGate();

        expect(gate.consume(analysis, '1HZ25V')).toBe(true);
        expect(gate.consume(analysis, '1HZ25V')).toBe(false);
        expect(gate.consume(analysis, '1HZ50V')).toBe(true);
    });
});
