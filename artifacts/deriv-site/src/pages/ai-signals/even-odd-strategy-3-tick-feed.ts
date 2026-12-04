import type { EvenOddStrategy3Tick } from '@/utils/even-odd-strategy-3';

export interface EvenOddTickApi {
    send: (request: Record<string, unknown>) => unknown;
    onMessage: () => {
        subscribe: (callback: (message: unknown) => void) => { unsubscribe: () => void };
    };
}

export interface EvenOddTickSymbol {
    code: string;
}

export type EvenOddTickFeedStatus = 'connecting' | 'warming' | 'live' | 'reconnecting' | 'error';

interface DerivTickMessage {
    msg_type?: string;
    req_id?: number | string;
    pip_size?: number | string;
    error?: { message?: string };
    history?: { times?: unknown[]; prices?: unknown[]; pip_size?: number | string };
    tick?: { epoch?: number | string; quote?: string | number; symbol?: string };
    subscription?: { id?: number | string };
}

interface SubscribeOptions {
    api: EvenOddTickApi;
    symbols: EvenOddTickSymbol[];
    onHistory: (symbol: string, ticks: EvenOddStrategy3Tick[], pipSize: number | null) => void;
    onTick: (symbol: string, tick: EvenOddStrategy3Tick, pipSize: number | null) => void;
    onStatus: (symbol: string, status: EvenOddTickFeedStatus, message?: string) => void;
}

const HISTORY_TIMEOUT_MS = 12_000;
const STALE_FEED_MS = 8_000;
const START_DELAY_MS = 100;
let nextRequestId = 1_700_000_000;

const parseMessage = (raw: unknown): DerivTickMessage => {
    if (typeof raw === 'string') {
        try { return JSON.parse(raw) as DerivTickMessage; } catch { return {}; }
    }
    if (!raw || typeof raw !== 'object') return {};
    const envelope = raw as { data?: unknown };
    const data = envelope.data;
    if (typeof data === 'string') {
        try { return JSON.parse(data) as DerivTickMessage; } catch { return {}; }
    }
    return (data && typeof data === 'object' ? data : raw) as DerivTickMessage;
};

export function subscribeToEvenOddStrategy3Ticks({
    api,
    symbols,
    onHistory,
    onTick,
    onStatus,
}: SubscribeOptions): () => void {
    let active = true;
    const requestToSymbol = new Map<number, string>();
    const currentRequestBySymbol = new Map<string, number>();
    const subscriptionToSymbol = new Map<string, string>();
    const subscriptionBySymbol = new Map<string, string | number>();
    const historyReceived = new Set<string>();
    const lastMessageAt = new Map<string, number>();
    const retriesBySymbol = new Map<string, number>();
    const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
    const historyTimers = new Map<string, ReturnType<typeof setTimeout>>();
    const startTimers = new Set<ReturnType<typeof setTimeout>>();
    const forgottenSubscriptions = new Set<string | number>();
    const pipSizeBySymbol = new Map<string, number | null>();

    const forget = (id: string | number) => {
        if (forgottenSubscriptions.has(id)) return;
        forgottenSubscriptions.add(id);
        try {
            void Promise.resolve(api.send({ forget: id })).catch(() => undefined);
        } catch {
            // The shared site connection may be closing; its owner handles reconnects.
        }
    };

    const clearHistoryTimer = (symbol: string) => {
        const timer = historyTimers.get(symbol);
        if (timer) clearTimeout(timer);
        historyTimers.delete(symbol);
    };

    const scheduleRetry = (symbol: string, message: string) => {
        if (!active || retryTimers.has(symbol)) return;
        const attempt = retriesBySymbol.get(symbol) ?? 0;
        retriesBySymbol.set(symbol, attempt + 1);
        onStatus(symbol, 'reconnecting', message);
        clearHistoryTimer(symbol);
        currentRequestBySymbol.delete(symbol);
        historyReceived.delete(symbol);
        lastMessageAt.delete(symbol);
        const subscriptionId = subscriptionBySymbol.get(symbol);
        if (subscriptionId !== undefined) {
            subscriptionBySymbol.delete(symbol);
            subscriptionToSymbol.delete(String(subscriptionId));
            forget(subscriptionId);
        }
        const timer = setTimeout(() => {
            retryTimers.delete(symbol);
            requestSymbol(symbol);
        }, Math.min(1_000 * (2 ** attempt), 10_000));
        retryTimers.set(symbol, timer);
    };

    const handleMessage = (message: DerivTickMessage) => {
        const requestId = Number(message.req_id);
        const requestedSymbol = Number.isFinite(requestId) ? requestToSymbol.get(requestId) : undefined;
        const subscriptionId = message.subscription?.id;
        const subscribedSymbol = subscriptionId !== undefined
            ? subscriptionToSymbol.get(String(subscriptionId))
            : undefined;
        const tickSymbol = message.tick?.symbol;
        const symbol = requestedSymbol ?? subscribedSymbol ?? tickSymbol;
        if (!symbol) return;

        if (!active) {
            if (subscriptionId !== undefined) forget(subscriptionId);
            return;
        }
        if (requestedSymbol && currentRequestBySymbol.get(requestedSymbol) !== requestId) {
            if (subscriptionId !== undefined) forget(subscriptionId);
            return;
        }
        if (requestedSymbol && subscriptionId !== undefined) {
            subscriptionToSymbol.set(String(subscriptionId), requestedSymbol);
            subscriptionBySymbol.set(requestedSymbol, subscriptionId);
        }

        if (message.error) {
            scheduleRetry(symbol, message.error.message || 'Deriv rejected the tick history request.');
            return;
        }

        const history = message.history;
        if (history && Array.isArray(history.times) && Array.isArray(history.prices) && !historyReceived.has(symbol)) {
            const ticks = history.times.flatMap((epoch, index) => {
                const numericEpoch = Number(epoch);
                const quote = history.prices?.[index];
                return Number.isFinite(numericEpoch) && (typeof quote === 'string' || typeof quote === 'number')
                    ? [{ epoch: numericEpoch, quote }]
                    : [];
            });
            if (!ticks.length) {
                scheduleRetry(symbol, 'No usable tick history was returned; retrying.');
                return;
            }
            historyReceived.add(symbol);
            lastMessageAt.set(symbol, Date.now());
            retriesBySymbol.delete(symbol);
            clearHistoryTimer(symbol);
            const rawPipSize = Number(message.pip_size ?? history.pip_size);
            const pipSize = Number.isInteger(rawPipSize) ? rawPipSize : null;
            pipSizeBySymbol.set(symbol, pipSize);
            onHistory(symbol, ticks, pipSize);
            onStatus(symbol, 'warming');
        }

        if (message.msg_type === 'tick' && message.tick && historyReceived.has(symbol)) {
            if (message.tick.symbol && message.tick.symbol !== symbol) return;
            const epoch = Number(message.tick.epoch);
            const quote = message.tick.quote;
            if (!Number.isFinite(epoch) || (typeof quote !== 'string' && typeof quote !== 'number')) return;
            lastMessageAt.set(symbol, Date.now());
            retriesBySymbol.delete(symbol);
            const rawPipSize = Number(message.pip_size);
            const pipSize = Number.isInteger(rawPipSize)
                ? rawPipSize
                : pipSizeBySymbol.get(symbol) ?? null;
            pipSizeBySymbol.set(symbol, pipSize);
            onTick(symbol, { epoch, quote }, pipSize);
            onStatus(symbol, 'live');
        }
    };

    function requestSymbol(symbol: string) {
        if (!active) return;
        const requestId = ++nextRequestId;
        requestToSymbol.set(requestId, symbol);
        currentRequestBySymbol.set(symbol, requestId);
        historyReceived.delete(symbol);
        onStatus(symbol, 'connecting');
        const timer = setTimeout(() => {
            if (currentRequestBySymbol.get(symbol) === requestId && !historyReceived.has(symbol)) {
                scheduleRetry(symbol, 'Tick history timed out; retrying.');
            }
        }, HISTORY_TIMEOUT_MS);
        historyTimers.set(symbol, timer);

        try {
            const result = api.send({
                ticks_history: symbol,
                count: 1_000,
                end: 'latest',
                style: 'ticks',
                subscribe: 1,
                req_id: requestId,
            });
            void Promise.resolve(result).then(response => {
                const message = parseMessage(response);
                if (message.error || message.history || message.tick || message.subscription) {
                    handleMessage({ ...message, req_id: message.req_id ?? requestId });
                }
            }).catch(error => {
                const detail = error?.error?.message ?? error?.message;
                scheduleRetry(symbol, typeof detail === 'string' ? detail : 'Tick history failed; retrying.');
            });
        } catch (error) {
            scheduleRetry(symbol, error instanceof Error ? error.message : 'Tick history request failed.');
        }
    }

    let messageSubscription: { unsubscribe: () => void } | undefined;
    try {
        messageSubscription = api.onMessage().subscribe(raw => handleMessage(parseMessage(raw)));
    } catch {
        symbols.forEach(({ code }) => onStatus(code, 'error', 'Could not listen to the site market-data connection.'));
        return () => undefined;
    }

    symbols.forEach(({ code }, index) => {
        onStatus(code, 'connecting');
        const timer = setTimeout(() => {
            startTimers.delete(timer);
            requestSymbol(code);
        }, index * START_DELAY_MS);
        startTimers.add(timer);
    });

    const watchdog = setInterval(() => {
        symbols.forEach(({ code }) => {
            const lastMessage = lastMessageAt.get(code);
            if (
                historyReceived.has(code) &&
                lastMessage !== undefined &&
                Date.now() - lastMessage > STALE_FEED_MS
            ) {
                scheduleRetry(code, 'Live ticks stopped arriving; restoring this market feed.');
            }
        });
    }, 2_000);

    return () => {
        active = false;
        clearInterval(watchdog);
        messageSubscription?.unsubscribe();
        startTimers.forEach(clearTimeout);
        retryTimers.forEach(clearTimeout);
        historyTimers.forEach(clearTimeout);
        subscriptionBySymbol.forEach(forget);
        retryTimers.clear();
        historyTimers.clear();
        subscriptionBySymbol.clear();
        subscriptionToSymbol.clear();
        currentRequestBySymbol.clear();
    };
}

