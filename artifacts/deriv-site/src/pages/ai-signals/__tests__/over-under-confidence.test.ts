import {
    calculateOverUnderRecentHitRate,
    getOverUnderLastDigit,
    OVER_UNDER_CONFIDENCE_TICK_WINDOW,
} from '../over-under-confidence';

describe('Over/Under signal confidence', () => {
    it('extracts the contract digit using the market precision', () => {
        expect(getOverUnderLastDigit(123.45, 2)).toBe(5);
        expect(getOverUnderLastDigit(123.4, 2)).toBe(0);
        expect(getOverUnderLastDigit(123, 0)).toBe(3);
        expect(getOverUnderLastDigit(Number.NaN, 2)).toBeNull();
    });

    it('reports the observed hit rate over the latest 60 ticks', () => {
        const digits = Array.from({ length: OVER_UNDER_CONFIDENCE_TICK_WINDOW }, (_, index) => index % 10);
        expect(calculateOverUnderRecentHitRate(digits, 'OVER', 4)).toBe(50);
        expect(calculateOverUnderRecentHitRate(digits, 'UNDER', 5)).toBe(50);
    });

    it('does not report a confidence value until 60 recent digits are available', () => {
        expect(calculateOverUnderRecentHitRate(Array(59).fill(9), 'OVER', 4)).toBeNull();
    });

    it('uses only the latest 60 digits and excludes barrier matches', () => {
        const digits = [...Array(60).fill(0), ...Array(60).fill(4)];
        expect(calculateOverUnderRecentHitRate(digits, 'OVER', 4)).toBe(0);
    });
});
