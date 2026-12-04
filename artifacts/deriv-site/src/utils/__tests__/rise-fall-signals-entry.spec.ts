import { RiseFallEntryGate } from '../rise-fall-signals-entry';

function observeQuotes(
    gate: RiseFallEntryGate,
    side: 'RISE' | 'FALL',
    quotes: number[],
    startEpoch = 1_700_000_000,
) {
    return quotes.map((quote, index) => {
        const tick = { epoch: startEpoch + index, quote };
        return gate.observe({
            side,
            symbol: '1HZ100V',
            quote,
            epoch: tick.epoch,
            tickIdentity: tick,
        });
    });
}

describe('Rise/Fall Signals tick entry gate', () => {
    it('triggers the locked Fall setup on three rising ticks then a falling tick', () => {
        const gate = new RiseFallEntryGate();
        const results = observeQuotes(gate, 'FALL', [100, 101, 102, 103, 102]);

        expect(results[results.length - 1]).toMatchObject({
            side: 'FALL',
            pattern: 'RRRF',
            tickDirection: 'F',
            matches: true,
            triggered: true,
            latched: true,
            reason: 'ready',
        });
    });

    it('triggers the locked Rise setup on three falling ticks then a rising tick', () => {
        const results = observeQuotes(new RiseFallEntryGate(), 'RISE', [100, 99, 98, 97, 98]);

        expect(results[results.length - 1]).toMatchObject({
            side: 'RISE',
            pattern: 'FFFR',
            tickDirection: 'R',
            matches: true,
            triggered: true,
            latched: true,
        });
    });

    it('does not trigger the opposite pattern for the locked side', () => {
        const results = observeQuotes(new RiseFallEntryGate(), 'RISE', [100, 101, 102, 103, 102]);

        expect(results[results.length - 1]).toMatchObject({
            pattern: 'RRRF',
            matches: false,
            triggered: false,
            reason: 'wrong_side_pattern',
        });
    });

    it('requires exactly three consecutive contrary ticks before the confirmation tick', () => {
        const results = observeQuotes(new RiseFallEntryGate(), 'FALL', [100, 101, 102, 103, 104, 103]);

        expect(results[results.length - 1]).toMatchObject({
            pattern: null,
            matches: false,
            triggered: false,
            reason: 'waiting_for_pattern',
        });
    });

    it('requires consecutive directional ticks and lets a flat tick break the pattern', () => {
        const results = observeQuotes(new RiseFallEntryGate(), 'FALL', [100, 101, 102, 102, 103, 102]);

        expect(results[results.length - 1]).toMatchObject({
            pattern: null,
            matches: false,
            triggered: false,
        });
        expect(results[3].tickDirection).toBe('=');
    });

    it('does not carry a partial tick pattern into the next one-minute candle', () => {
        const results = observeQuotes(
            new RiseFallEntryGate(),
            'FALL',
            [100, 101, 102, 103, 102],
            1_700_000_038,
        );

        expect(results[2].candleTime).not.toBe(results[1].candleTime);
        expect(results[4]).toMatchObject({
            matches: false,
            triggered: false,
            pattern: null,
        });
    });

    it('keeps the entry gate open after confirmation, including across one-minute candles', () => {
        const gate = new RiseFallEntryGate();
        const results = observeQuotes(gate, 'FALL', [100, 101, 102, 103, 102], 1_700_000_040);
        const nextCandleTick = gate.observe({
            side: 'FALL',
            symbol: '1HZ100V',
            quote: 103,
            epoch: 1_700_000_100,
            tickIdentity: { epoch: 1_700_000_100, quote: 103 },
        });

        expect(results[4].triggered).toBe(true);
        expect(nextCandleTick).toMatchObject({
            matches: true,
            triggered: false,
            latched: true,
            reason: 'latched',
        });
        expect(nextCandleTick.candleTime).not.toBe(results[4].candleTime);
        expect(nextCandleTick.tickSequence).toHaveLength(1);
    });

    it('does not count the same broker tick twice', () => {
        const gate = new RiseFallEntryGate();
        const tick = { epoch: 1_700_000_000, quote: 100 };
        const input = {
            side: 'FALL',
            symbol: '1HZ100V',
            quote: tick.quote,
            epoch: tick.epoch,
            tickIdentity: tick,
        };

        expect(gate.observe(input).tickDirection).toBe('START');
        expect(gate.observe(input)).toMatchObject({
            duplicate: true,
            reason: 'duplicate_tick',
        });
    });

    it('rejects invalid sides and malformed ticks', () => {
        const gate = new RiseFallEntryGate();
        expect(gate.observe({
            side: 'WAIT',
            symbol: '1HZ100V',
            quote: 100,
            epoch: 1_700_000_000,
            tickIdentity: {},
        }).reason).toBe('invalid_side');
        expect(gate.observe({
            side: 'RISE',
            symbol: '1HZ100V',
            quote: Number.NaN,
            epoch: 1_700_000_000,
            tickIdentity: {},
        }).reason).toBe('invalid_tick');
    });
});
