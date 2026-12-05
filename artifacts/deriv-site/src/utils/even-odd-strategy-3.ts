import type { DerivVolatility } from './deriv-volatilities';

export const EVEN_ODD_STRATEGY_3_TICK_WINDOW = 1_000;
export const EVEN_ODD_STRATEGY_3_SUPPORT_THRESHOLD = 0.1;

export type EvenOddStrategy3Side = 'EVEN' | 'ODD';

export interface EvenOddStrategy3Tick {
    epoch: number;
    quote: string | number;
}

export interface EvenOddStrategy3DigitCount {
    digit: number;
    count: number;
    percentage: number;
}

export interface EvenOddStrategy3Analysis {
    tickCount: number;
    isReady: boolean;
    counts: EvenOddStrategy3DigitCount[];
    least: EvenOddStrategy3DigitCount | null;
    secondLeast: EvenOddStrategy3DigitCount | null;
    side: EvenOddStrategy3Side | null;
    evenPercentage: number;
    oddPercentage: number;
    sidePercentage: number | null;
    supportingDigits: EvenOddStrategy3DigitCount[];
    supportTotalPercentage: number;
    isQualified: boolean;
}

export interface EvenOddStrategy3Market {
    symbol: DerivVolatility;
    analysis: EvenOddStrategy3Analysis;
    feedFresh: boolean;
}

export const getEvenOddStrategy3LastDigit = (quote: unknown, pipSize: unknown): number | null => {
    const price = Number(quote);
    const precision = Number(pipSize);
    if (!Number.isFinite(price) || !Number.isInteger(precision) || precision < 1 || precision > 10) return null;
    const decimals = Math.abs(price).toFixed(precision).split('.')[1] ?? '';
    const digit = Number(decimals[decimals.length - 1]);
    return Number.isInteger(digit) && digit >= 0 && digit <= 9 ? digit : null;
};

export const analyzeEvenOddStrategy3Ticks = (
    ticks: unknown,
    pipSize: unknown,
): EvenOddStrategy3Analysis => {
    const source = Array.isArray(ticks) ? ticks.slice(-EVEN_ODD_STRATEGY_3_TICK_WINDOW) : [];
    const counts = Array.from({ length: 10 }, (_, digit) => ({ digit, count: 0, percentage: 0 }));
    let tickCount = 0;

    for (const tick of source) {
        const digit = getEvenOddStrategy3LastDigit((tick as EvenOddStrategy3Tick)?.quote, pipSize);
        if (digit === null) continue;
        counts[digit].count += 1;
        tickCount += 1;
    }

    for (const count of counts) {
        count.percentage = tickCount ? (count.count / tickCount) * 100 : 0;
    }

    const orderedLeast = counts.slice().sort((left, right) => left.count - right.count || left.digit - right.digit);
    const least = tickCount ? orderedLeast[0] : null;
    const secondLeast = tickCount ? orderedLeast[1] : null;
    const side: EvenOddStrategy3Side | null = least && secondLeast && least.digit % 2 === secondLeast.digit % 2
        ? least.digit % 2 === 0 ? 'EVEN' : 'ODD'
        : null;
    const evenCount = counts.filter(count => count.digit % 2 === 0).reduce((sum, count) => sum + count.count, 0);
    const oddCount = tickCount - evenCount;
    const evenPercentage = tickCount ? (evenCount / tickCount) * 100 : 0;
    const oddPercentage = tickCount ? (oddCount / tickCount) * 100 : 0;
    const sidePercentage = side === 'EVEN' ? evenPercentage : side === 'ODD' ? oddPercentage : null;
    const rareDigits = new Set([least?.digit, secondLeast?.digit]);
    const supportingDigits = side
        ? counts
            .filter(count =>
                !rareDigits.has(count.digit) &&
                count.digit % 2 === (side === 'EVEN' ? 0 : 1) &&
                count.percentage > EVEN_ODD_STRATEGY_3_SUPPORT_THRESHOLD * 100,
            )
            .sort((left, right) => right.count - left.count || left.digit - right.digit)
        : [];
    const isReady = tickCount === EVEN_ODD_STRATEGY_3_TICK_WINDOW;
    const isQualified = isReady && side !== null && sidePercentage !== null &&
        sidePercentage > 50 && supportingDigits.length >= 2;

    return {
        tickCount,
        isReady,
        counts,
        least,
        secondLeast,
        side,
        evenPercentage,
        oddPercentage,
        sidePercentage,
        supportingDigits,
        supportTotalPercentage: supportingDigits.slice(0, 2).reduce((sum, count) => sum + count.percentage, 0),
        isQualified,
    };
};

export const rankEvenOddStrategy3Markets = <T extends EvenOddStrategy3Market>(
    markets: T[],
): T[] =>
    markets.slice().sort((left, right) => {
        const leftQualified = left.feedFresh && left.analysis.isQualified;
        const rightQualified = right.feedFresh && right.analysis.isQualified;
        if (leftQualified !== rightQualified) return leftQualified ? -1 : 1;
        if (left.feedFresh !== right.feedFresh) return left.feedFresh ? -1 : 1;

        const supportCount = right.analysis.supportingDigits.length - left.analysis.supportingDigits.length;
        if (supportCount !== 0) return supportCount;

        const supportTotal = right.analysis.supportTotalPercentage - left.analysis.supportTotalPercentage;
        if (supportTotal !== 0) return supportTotal;

        return left.symbol.code.localeCompare(right.symbol.code);
    });

