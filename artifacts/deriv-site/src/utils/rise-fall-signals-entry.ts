export type RiseFallEntrySide = 'RISE' | 'FALL';
export type RiseFallTickDirection = 'R' | 'F' | '=' | 'START';

export interface RiseFallTickSequenceItem {
    direction: RiseFallTickDirection;
    quote: string;
    epoch: number;
}

export interface RiseFallEntryAnalysis {
    side: RiseFallEntrySide | null;
    symbol: string;
    quote: string | null;
    epoch: number | null;
    candleTime: number | null;
    tickDirection: RiseFallTickDirection | null;
    tickSequence: RiseFallTickSequenceItem[];
    pattern: string | null;
    matches: boolean;
    triggered: boolean;
    latched: boolean;
    duplicate: boolean;
    reason: 'ready' | 'latched' | 'waiting_for_pattern' | 'wrong_side_pattern' | 'invalid_side' | 'invalid_tick' | 'duplicate_tick';
}

interface RiseFallEntryState {
    candleTime: number | null;
    previousQuote: number | null;
    lastTickIdentity: unknown;
    tickSequence: RiseFallTickSequenceItem[];
    lastDirection: 'R' | 'F' | null;
    directionRunLength: number;
    latched: boolean;
    pattern: string | null;
}

const expectedPatternForSide = (side: RiseFallEntrySide) => (side === 'FALL' ? 'RRRF' : 'FFFR');

const baseAnalysis = (symbol: string, side: RiseFallEntrySide | null): RiseFallEntryAnalysis => ({
    side,
    symbol,
    quote: null,
    epoch: null,
    candleTime: null,
    tickDirection: null,
    tickSequence: [],
    pattern: null,
    matches: false,
    triggered: false,
    latched: false,
    duplicate: false,
    reason: 'waiting_for_pattern',
});

/**
 * Uses the selected one-minute signal direction as a lock, then waits for
 * three contrary price ticks and one confirming tick before enabling buys.
 * Once confirmed, the gate stays open for the remainder of the bot run.
 */
export class RiseFallEntryGate {
    private readonly states = new Map<string, RiseFallEntryState>();

    observe({
        side,
        symbol,
        quote,
        epoch,
        tickIdentity,
    }: {
        side: string;
        symbol: string;
        quote: unknown;
        epoch: number;
        tickIdentity: unknown;
    }): RiseFallEntryAnalysis {
        const normalizedSide = String(side ?? '').trim().toUpperCase();
        const selectedSide: RiseFallEntrySide | null =
            normalizedSide === 'RISE' || normalizedSide === 'FALL' ? normalizedSide : null;
        const result = baseAnalysis(symbol, selectedSide);
        if (!selectedSide) return { ...result, reason: 'invalid_side' };

        const numericQuote = Number(quote);
        const numericEpoch = Number(epoch);
        if (!symbol || !Number.isFinite(numericQuote) || !Number.isFinite(numericEpoch)) {
            return { ...result, reason: 'invalid_tick' };
        }

        const stateKey = `${symbol}:${selectedSide}`;
        let state = this.states.get(stateKey);
        if (!state) {
            state = {
                candleTime: null,
                previousQuote: null,
                lastTickIdentity: null,
                tickSequence: [],
                lastDirection: null,
                directionRunLength: 0,
                latched: false,
                pattern: null,
            };
            this.states.set(stateKey, state);
        }

        if (state.lastTickIdentity === tickIdentity) {
            return {
                ...result,
                quote: String(quote),
                epoch: numericEpoch,
                candleTime: state.candleTime,
                tickSequence: [...state.tickSequence],
                pattern: state.pattern,
                matches: state.latched,
                latched: state.latched,
                duplicate: true,
                reason: 'duplicate_tick',
            };
        }

        const candleTime = Math.floor(numericEpoch / 60) * 60;
        if (state.candleTime !== null && state.candleTime !== candleTime) {
            // The tick pattern must form inside one one-minute candle. Keep the
            // latched entry state, but start a fresh visible sequence each minute.
            state.tickSequence = [];
            state.lastDirection = null;
            state.directionRunLength = 0;
            state.pattern = null;
        }
        state.candleTime = candleTime;
        state.lastTickIdentity = tickIdentity;

        const tickDirection: RiseFallTickDirection =
            state.previousQuote === null
                ? 'START'
                : numericQuote > state.previousQuote
                  ? 'R'
                  : numericQuote < state.previousQuote
                    ? 'F'
                    : '=';
        state.previousQuote = numericQuote;
        state.tickSequence.push({
            direction: tickDirection,
            quote: String(quote),
            epoch: numericEpoch,
        });

        let currentPattern: string | null = null;
        if (tickDirection === 'R' || tickDirection === 'F') {
            if (state.lastDirection && state.lastDirection !== tickDirection) {
                if (state.directionRunLength === 3) {
                    currentPattern = `${state.lastDirection.repeat(3)}${tickDirection}`;
                }
                state.lastDirection = tickDirection;
                state.directionRunLength = 1;
            } else {
                state.lastDirection = tickDirection;
                state.directionRunLength += 1;
            }
        } else if (tickDirection === '=') {
            // A flat quote interrupts a consecutive directional pattern.
            state.lastDirection = null;
            state.directionRunLength = 0;
        }

        const triggered =
            !state.latched &&
            currentPattern !== null &&
            currentPattern === expectedPatternForSide(selectedSide);
        if (triggered) {
            state.latched = true;
        }
        state.pattern = currentPattern;

        const wrongSidePattern =
            currentPattern !== null && currentPattern !== expectedPatternForSide(selectedSide);
        return {
            ...result,
            quote: String(quote),
            epoch: numericEpoch,
            candleTime,
            tickDirection,
            tickSequence: [...state.tickSequence],
            pattern: state.pattern,
            matches: state.latched,
            triggered,
            latched: state.latched,
            reason: triggered
                ? 'ready'
                : state.latched
                  ? 'latched'
                  : wrongSidePattern
                    ? 'wrong_side_pattern'
                    : 'waiting_for_pattern',
        };
    }
}
