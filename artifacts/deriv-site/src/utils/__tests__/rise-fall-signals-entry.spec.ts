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
    it('triggers the locked Fall setup as soon as the third rising tick arrives', () => {
        const gate = new RiseFallEntryGate();
        const results = observeQuotes(gate, 'FALL', [100, 101, 102, 103]);

        expect(results[results.length - 1]).toMatchObject({
            side: 'FALL',
            pattern: 'RRR',
            tickDirection: 'R',
            matches: true,
            triggered: true,
            latched: true,
            reason: 'ready',
        });
    });

    it('triggers the locked Rise setup as soon as the third falling tick arrives', () => {
        const results = observeQuotes(new RiseFallEntryGate(), 'RISE', [100, 99, 98, 97]);

        expect(results[results.length - 1]).toMatchObject({
            side: 'RISE',
            pattern: 'FFF',
            tickDirection: 'F',
            matches: true,
            triggered: true,
            latched: true,
        });
    });

    it('does not trigger the opposite pattern for the locked side', () => {
        const results = observeQuotes(new RiseFallEntryGate(), 'RISE', [100, 101, 102, 103]);

        expect(results[results.length - 1]).toMatchObject({
            pattern: 'RRR',
            matches: false,
            triggered: false,
            reason: 'wrong_side_pattern',
        });
    });

    it('keeps the gate latched when the three-tick run continues without a reversal', () => {
        const results = observeQuotes(new RiseFallEntryGate(), 'RISE', [100, 99, 98, 97, 96]);

        expect(results[3]).toMatchObject({ pattern: 'FFF', triggered: true, tickDirection: 'F' });
        expect(results[4]).toMatchObject({ matches: true, triggered: false, latched: true, reason: 'latched' });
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

    it('does not count a candle-boundary quote as one of the three entry ticks', () => {
        const results = observeQuotes(
            new RiseFallEntryGate(),
            'RISE',
            [100, 99, 98, 97, 96, 95],
            1_700_000_038,
        );

        expect(results[4]).toMatchObject({ tickDirection: 'F', matches: false, triggered: false });
        expect(results[5]).toMatchObject({ pattern: 'FFF', matches: true, triggered: true });
    });

    it('keeps the entry gate open after the trigger, including across one-minute candles', () => {
        const gate = new RiseFallEntryGate();
        const results = observeQuotes(gate, 'FALL', [100, 101, 102, 103], 1_700_000_040);
        const nextCandleTick = gate.observe({
            side: 'FALL',
            symbol: '1HZ100V',
            quote: 104,
            epoch: 1_700_000_100,
            tickIdentity: { epoch: 1_700_000_100, quote: 104 },
        });

        expect(results[3].triggered).toBe(true);
        expect(nextCandleTick).toMatchObject({
            matches: true,
            triggered: false,
            latched: true,
            reason: 'latched',
        });
        expect(nextCandleTick.candleTime).not.toBe(results[3].candleTime);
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
