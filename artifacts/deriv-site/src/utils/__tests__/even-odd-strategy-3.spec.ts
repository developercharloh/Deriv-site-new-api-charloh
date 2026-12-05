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

    it('uses the least and second-least odd digits when odd has the majority share', () => {
        const analysis = analyzeEvenOddStrategy3Ticks(
            ticksForCounts([80, 10, 100, 10, 100, 150, 100, 150, 100, 200]),
            2,
        );

        expect(analysis.isReady).toBe(true);
        expect(analysis.least?.digit).toBe(1);
        expect(analysis.secondLeast?.digit).toBe(3);
        expect(analysis.side).toBe('ODD');
        expect(analysis.evenPercentage).toBe(48);
        expect(analysis.oddPercentage).toBe(52);
        expect(analysis.sidePercentage).toBe(52);
        expect(analysis.supportingDigits.map(item => item.digit)).toEqual([9, 5, 7]);
        expect(analysis.isQualified).toBe(true);
    });

    it('does not signal when the candidate parity has less than half of the last 1,000 digits', () => {
        const analysis = analyzeEvenOddStrategy3Ticks(
            ticksForCounts([130, 5, 130, 5, 130, 130, 130, 130, 130, 80]),
            2,
        );

        expect(analysis.side).toBe('ODD');
        expect(analysis.oddPercentage).toBe(35);
        expect(analysis.evenPercentage).toBe(65);
        expect(analysis.isQualified).toBe(false);
    });

    it('does not signal when the candidate parity is exactly half of the sample', () => {
        const analysis = analyzeEvenOddStrategy3Ticks(
            ticksForCounts([100, 10, 100, 10, 100, 150, 100, 150, 100, 180]),
            2,
        );

        expect(analysis.side).toBe('ODD');
        expect(analysis.sidePercentage).toBe(50);
        expect(analysis.isQualified).toBe(false);
    });

    it('waits for 1,000 usable ticks and ranks qualified markets first', () => {
        const counts = [80, 10, 100, 10, 100, 150, 100, 150, 100, 200];
        const analysis = analyzeEvenOddStrategy3Ticks(ticksForCounts(counts).slice(0, 999), 2);
        expect(analysis.isReady).toBe(false);
        expect(analysis.isQualified).toBe(false);

        const strong = analyzeEvenOddStrategy3Ticks(ticksForCounts(counts), 2);
        const other = analyzeEvenOddStrategy3Ticks(
            ticksForCounts([96, 10, 96, 10, 96, 164, 96, 164, 96, 172]),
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
            ticksForCounts([88, 10, 88, 10, 88, 260, 88, 260, 88, 20]),
            2,
        );
        const lowerSupport = analyzeEvenOddStrategy3Ticks(
            ticksForCounts([90, 10, 90, 10, 90, 240, 90, 240, 90, 50]),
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
