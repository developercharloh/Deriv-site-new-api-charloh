import {
    advanceEvenOddStrategy2ParityPattern,
    analyzeEvenOddStrategy2Candles,
    getEvenOddStrategy2RunCap,
    getEvenOddStrategy2RsiZone,
    isEvenOddStrategy2RsiAllowed,
} from '../even-odd-strategy-2';

describe('Even Odd Strategy 2 rule helpers', () => {
    it.each([
        [30, '30-40'],
        [40, '30-40'],
        [45, '45-55'],
        [55, '45-55'],
        [60, '60-70'],
        [70, '60-70'],
        [44.99, null],
        [56, null],
        [71, null],
    ] as const)('classifies RSI %s into the documented zone', (rsi, zone) => {
        expect(getEvenOddStrategy2RsiZone(rsi)).toBe(zone);
    });

    it('applies side-specific RSI ranges and entry caps', () => {
        expect(getEvenOddStrategy2RunCap('45-55')).toBe(10);
        expect(getEvenOddStrategy2RunCap('60-70')).toBe(5);
        expect(getEvenOddStrategy2RunCap(null)).toBe(0);
        expect(isEvenOddStrategy2RsiAllowed('60-70', 'EVEN')).toBe(true);
        expect(isEvenOddStrategy2RsiAllowed('60-70', 'ODD')).toBe(false);
        expect(isEvenOddStrategy2RsiAllowed('30-40', 'ODD')).toBe(true);
        expect(isEvenOddStrategy2RsiAllowed('30-40', 'EVEN')).toBe(false);
    });

    it('requires two or more opposite-parity digits followed by the selected parity', () => {
        let state = { parity: null as 'EVEN' | 'ODD' | null, count: 0 };
        const firstOdd = advanceEvenOddStrategy2ParityPattern('EVEN', 1, state);
        expect(firstOdd.ready).toBe(false);
        state = firstOdd.state;

        const secondOdd = advanceEvenOddStrategy2ParityPattern('EVEN', 3, state);
        expect(secondOdd.ready).toBe(false);
        state = secondOdd.state;

        const evenConfirmation = advanceEvenOddStrategy2ParityPattern('EVEN', 2, state);
        expect(evenConfirmation.ready).toBe(true);
        expect(evenConfirmation.state).toEqual({ parity: null, count: 0 });
    });

    it('does not accept a confirmation after only one opposite-parity digit', () => {
        const oneOdd = advanceEvenOddStrategy2ParityPattern('EVEN', 1, { parity: null, count: 0 });
        const prematureEven = advanceEvenOddStrategy2ParityPattern('EVEN', 2, oneOdd.state);
        expect(prematureEven.ready).toBe(false);
        expect(prematureEven.state).toEqual({ parity: null, count: 0 });
    });

    it('recognizes EEO for ODD as the mirrored confirmation pattern', () => {
        const firstEven = advanceEvenOddStrategy2ParityPattern('ODD', 2, { parity: null, count: 0 });
        const secondEven = advanceEvenOddStrategy2ParityPattern('ODD', 4, firstEven.state);
        const oddConfirmation = advanceEvenOddStrategy2ParityPattern('ODD', 7, secondEven.state);
        expect(oddConfirmation.ready).toBe(true);
    });

    it('waits for 40 candles to measure 20 prior Bollinger widths', () => {
        const candles = Array.from({ length: 39 }, (_, index) => ({
            time: index * 60,
            open: 100 + index,
            high: 101 + index,
            low: 99 + index,
            close: 100 + index,
        }));
        const incomplete = analyzeEvenOddStrategy2Candles({
            candles,
            expectedCandleTime: candles[candles.length - 1].time,
        });
        expect(incomplete.reason).toBe('waiting_for_candles');

        candles.push({
            time: 39 * 60,
            open: 139,
            high: 140,
            low: 138,
            close: 139,
        });
        const completeHistory = analyzeEvenOddStrategy2Candles({
            candles,
            expectedCandleTime: candles[candles.length - 1].time,
        });
        expect(completeHistory.reason).not.toBe('waiting_for_candles');
        expect(completeHistory.candleTime).toBe(39 * 60);
        expect(completeHistory.bollingerWidth).not.toBeNull();
    });

    it('recognizes an EVEN setup when all Strategy 2 indicator filters align', () => {
        let readyAnalysis: ReturnType<typeof analyzeEvenOddStrategy2Candles> | null = null;
        for (let phase = 0; phase < Math.PI * 2 && !readyAnalysis; phase += Math.PI / 4) {
            for (const drift of [0.02, 0.05, 0.08, 0.11]) {
                for (const acceleration of [0.001, 0.003, 0.006]) {
                    for (const amplitude of [0.04, 0.08, 0.12]) {
                        const closes = Array.from({ length: 100 }, (_, index) =>
                            100 + 2.5 * Math.sin(index * 1.7)
                        );
                        for (let step = 0; step < 20; step += 1) {
                            const move = drift + acceleration * step + amplitude * Math.sin(step * 2.1 + phase);
                            closes.push(closes[closes.length - 1] + move);
                        }
                        const candles = closes.map((close, index) => ({
                            time: index * 60,
                            open: close - 0.01,
                            high: close + 0.02,
                            low: close - 0.02,
                            close,
                        }));
                        const analysis = analyzeEvenOddStrategy2Candles({
                            candles,
                            expectedCandleTime: candles[candles.length - 1].time,
                        });
                        if (analysis.signal === 'EVEN') {
                            readyAnalysis = analysis;
                            break;
                        }
                    }
                    if (readyAnalysis) break;
                }
                if (readyAnalysis) break;
            }
        }

        expect(readyAnalysis).not.toBeNull();
        expect(readyAnalysis?.reason).toBe('ready_even');
        expect(readyAnalysis?.bandIsSlender).toBe(true);
        expect(readyAnalysis?.rsiAllowsEven).toBe(true);
    });

    it('recognizes an ODD setup when the lower RSI zone and bearish filters align', () => {
        let readyAnalysis: ReturnType<typeof analyzeEvenOddStrategy2Candles> | null = null;
        for (let phase = 0; phase < Math.PI * 2 && !readyAnalysis; phase += Math.PI / 4) {
            for (const drift of [0.02, 0.05, 0.08, 0.11]) {
                for (const acceleration of [0.001, 0.003, 0.006]) {
                    for (const amplitude of [0.04, 0.08, 0.12]) {
                        const closes = Array.from({ length: 100 }, (_, index) =>
                            100 + 2.5 * Math.sin(index * 1.7)
                        );
                        for (let step = 0; step < 20; step += 1) {
                            const move = -drift - acceleration * step + amplitude * Math.sin(step * 2.1 + phase);
                            closes.push(closes[closes.length - 1] + move);
                        }
                        const candles = closes.map((close, index) => ({
                            time: index * 60,
                            open: close + 0.01,
                            high: close + 0.02,
                            low: close - 0.02,
                            close,
                        }));
                        const analysis = analyzeEvenOddStrategy2Candles({
                            candles,
                            expectedCandleTime: candles[candles.length - 1].time,
                        });
                        if (analysis.signal === 'ODD') {
                            readyAnalysis = analysis;
                            break;
                        }
                    }
                    if (readyAnalysis) break;
                }
                if (readyAnalysis) break;
            }
        }

        expect(readyAnalysis).not.toBeNull();
        expect(readyAnalysis?.reason).toBe('ready_odd');
        expect(readyAnalysis?.bandIsSlender).toBe(true);
        expect(readyAnalysis?.rsiAllowsOdd).toBe(true);
    });
});
