export type RiseFallEntrySide = 'RISE' | 'FALL';

export interface RiseFallEntryCandle {
    time: number;
    open: number;
    close: number;
}

export interface RiseFallEntryAnalysis {
    side: RiseFallEntrySide;
    pattern: string | null;
    triggerCandleTime: number | null;
    matches: boolean;
    reason: 'ready' | 'invalid_side' | 'missing_current_candle' | 'insufficient_history' | 'candle_gap' | 'flat_candle' | 'pattern_mismatch';
}

const CANDLE_SECONDS = 60;

export function evaluateRiseFallEntryPattern({
    candles,
    side,
    expectedCurrentCandleTime,
}: {
    candles: RiseFallEntryCandle[];
    side: string;
    expectedCurrentCandleTime: number;
}): RiseFallEntryAnalysis {
    const selectedSide = String(side ?? '').trim().toUpperCase();
    const normalizedSide: RiseFallEntrySide | null =
        selectedSide === 'RISE' || selectedSide === 'FALL' ? selectedSide : null;
    const base = {
        side: normalizedSide ?? 'RISE' as const,
        pattern: null,
        triggerCandleTime: null,
        matches: false,
    };

    if (!normalizedSide) return { ...base, reason: 'invalid_side' };

    const uniqueCandles = new Map<number, RiseFallEntryCandle>();
    for (const candle of candles) {
        const time = Number(candle.time);
        const open = Number(candle.open);
        const close = Number(candle.close);
        if (!Number.isFinite(time) || !Number.isFinite(open) || !Number.isFinite(close)) continue;
        uniqueCandles.set(time, { time, open, close });
    }
    const ordered = [...uniqueCandles.values()].sort((a, b) => a.time - b.time);
    const currentCandle = ordered[ordered.length - 1];
    if (!currentCandle || currentCandle.time !== expectedCurrentCandleTime) {
        return { ...base, reason: 'missing_current_candle' };
    }

    const completed = ordered.filter(candle => candle.time < expectedCurrentCandleTime).slice(-4);
    if (completed.length < 4) return { ...base, reason: 'insufficient_history' };
    if (completed.some((candle, index) =>
        index > 0 && candle.time - completed[index - 1].time !== CANDLE_SECONDS
    )) {
        return { ...base, reason: 'candle_gap' };
    }

    const colors = completed.map(candle => {
        if (candle.close > candle.open) return 'R';
        if (candle.close < candle.open) return 'F';
        return null;
    });
    if (colors.some(color => color === null)) return { ...base, reason: 'flat_candle' };

    const pattern = colors.join('');
    const expectedPattern = normalizedSide === 'RISE' ? 'FFFR' : 'RRRF';
    if (pattern !== expectedPattern) {
        return { ...base, pattern, reason: 'pattern_mismatch' };
    }

    return {
        ...base,
        pattern,
        triggerCandleTime: completed[3].time,
        matches: true,
        reason: 'ready',
    };
}

/**
 * Claims each matching fourth candle once per market, even while the Blockly
 * before-purchase gate is evaluated repeatedly on the same live tick stream.
 */
export class RiseFallEntryGate {
    private readonly consumedCandleBySymbol = new Map<string, number>();

    consume(analysis: RiseFallEntryAnalysis, symbol: string): boolean {
        if (!analysis.matches || analysis.triggerCandleTime === null || !symbol) return false;
        if (this.consumedCandleBySymbol.get(symbol) === analysis.triggerCandleTime) return false;
        this.consumedCandleBySymbol.set(symbol, analysis.triggerCandleTime);
        return true;
    }
}
