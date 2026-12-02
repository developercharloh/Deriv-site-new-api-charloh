export const OVER_UNDER_CONFIDENCE_TICK_WINDOW = 60;

export const getOverUnderLastDigit = (price: number, pipSize: number): number | null => {
    if (!Number.isFinite(price) || !Number.isInteger(pipSize) || pipSize < 0 || pipSize > 20) {
        return null;
    }

    return Math.round(Math.abs(price) * (10 ** pipSize)) % 10;
};

export const calculateOverUnderRecentHitRate = (
    digits: number[],
    side: 'OVER' | 'UNDER',
    barrier: number,
): number | null => {
    if (digits.length < OVER_UNDER_CONFIDENCE_TICK_WINDOW) return null;

    const recentDigits = digits.slice(-OVER_UNDER_CONFIDENCE_TICK_WINDOW);
    const wins = recentDigits.filter(digit => side === 'OVER' ? digit > barrier : digit < barrier).length;
    return Math.round((wins / OVER_UNDER_CONFIDENCE_TICK_WINDOW) * 100);
};
