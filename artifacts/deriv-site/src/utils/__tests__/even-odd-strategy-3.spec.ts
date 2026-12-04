import {
    analyzeEvenOddStrategy3Ticks,
    getEvenOddStrategy3LastDigit,
    rankEvenOddStrategy3Markets,
    type EvenOddStrategy3Market,
} from '../even-odd-strategy-3';
import { DERIV_CONTINUOUS_VOLATILITIES } from '../deriv-volatilities';

const ticksForCounts = (counts: number[]) =>
    counts.flatMap((count, digit) =>
        Array.from({ length: count }, (_, index) => ({
            epoch: index,
            quote: `100.${String(digit).padStart(2, '0')}`,
        })),
    );

describe('Even/Odd Strategy 3 tick analysis', () => {
    it('extracts the final quoted decimal digit at the market precision', () => {
        expect(getEvenOddStrategy3LastDigit('100.015', 3)).toBe(5);
        expect(getEvenOddStrategy3LastDigit(100.02, 2)).toBe(2);
        expect(getEvenOddStrategy3LastDigit('100.2', 0)).toBeNull();
    });

    it('uses the least and second-least odd digits and requires two other odd digits above ten percent', () => {
        const analysis = analyzeEvenOddStrategy3Ticks(
            ticksForCounts([120, 10, 120, 10, 120, 120, 120, 120, 120, 140]),
            2,
        );

        expect(analysis.isReady).toBe(true);
        expect(analysis.least?.digit).toBe(1);
        expect(analysis.secondLeast?.digit).toBe(3);
        expect(analysis.side).toBe('ODD');
        expect(analysis.supportingDigits.map(item => item.digit)).toEqual([9, 5, 7]);
        expect(analysis.isQualified).toBe(true);
    });

    it('does not require the selected parity to have the greater combined percentage', () => {
        const analysis = analyzeEvenOddStrategy3Ticks(
            ticksForCounts([130, 5, 130, 5, 130, 130, 130, 130, 130, 80]),
            2,
        );

        expect(analysis.side).toBe('ODD');
        expect(analysis.isQualified).toBe(true);
        const oddShare = analysis.counts.filter(item => item.digit % 2 === 1).reduce((sum, item) => sum + item.count, 0);
        const evenShare = analysis.counts.filter(item => item.digit % 2 === 0).reduce((sum, item) => sum + item.count, 0);
        expect(evenShare).toBeGreaterThan(oddShare);
    });

    it('waits for 1,000 usable ticks and ranks qualified markets first', () => {
        const counts = [120, 10, 120, 10, 120, 120, 120, 120, 120, 140];
        const analysis = analyzeEvenOddStrategy3Ticks(ticksForCounts(counts).slice(0, 999), 2);
        expect(analysis.isReady).toBe(false);
        expect(analysis.isQualified).toBe(false);

        const strong = analyzeEvenOddStrategy3Ticks(ticksForCounts(counts), 2);
        const other = analyzeEvenOddStrategy3Ticks(
            ticksForCounts([130, 10, 130, 10, 130, 120, 130, 110, 130, 100]),
            2,
        );
        const markets: EvenOddStrategy3Market[] = [
            { symbol: DERIV_CONTINUOUS_VOLATILITIES[1], analysis: strong, feedFresh: true },
            { symbol: DERIV_CONTINUOUS_VOLATILITIES[0], analysis: other, feedFresh: true },
        ];

        expect(rankEvenOddStrategy3Markets(markets)[0].symbol.code).toBe(DERIV_CONTINUOUS_VOLATILITIES[1].code);
    });

    it('ranks markets with the same number of supporters by their combined top-two share', () => {
        const higherSupport = analyzeEvenOddStrategy3Ticks(
            ticksForCounts([120, 10, 120, 10, 120, 150, 120, 150, 120, 80]),
            2,
        );
        const lowerSupport = analyzeEvenOddStrategy3Ticks(
            ticksForCounts([132, 10, 132, 10, 132, 110, 132, 110, 132, 100]),
            2,
        );
        const markets: EvenOddStrategy3Market[] = [
            { symbol: DERIV_CONTINUOUS_VOLATILITIES[0], analysis: lowerSupport, feedFresh: true },
            { symbol: DERIV_CONTINUOUS_VOLATILITIES[1], analysis: higherSupport, feedFresh: true },
        ];

        expect(higherSupport.supportingDigits).toHaveLength(2);
        expect(lowerSupport.supportingDigits).toHaveLength(2);
        expect(rankEvenOddStrategy3Markets(markets)[0].symbol.code).toBe(DERIV_CONTINUOUS_VOLATILITIES[1].code);
    });
});
