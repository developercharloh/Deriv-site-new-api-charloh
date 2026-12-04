import { DERIV_CONTINUOUS_VOLATILITIES } from '@/utils/deriv-volatilities';
import {
    subscribeToEvenOddStrategy3Ticks,
    type EvenOddTickApi,
} from '../even-odd-strategy-3-tick-feed';

describe('Even/Odd Strategy 3 tick feed', () => {
    afterEach(() => jest.useRealTimers());

    it('loads 1,000 ticks and subscribes each continuous market on the shared connection', async () => {
        jest.useFakeTimers();
        let listener: ((message: unknown) => void) | undefined;
        const history = jest.fn();
        const tick = jest.fn();
        const status = jest.fn();
        const api: EvenOddTickApi = {
            onMessage: () => ({
                subscribe: callback => {
                    listener = callback;
                    return { unsubscribe: jest.fn() };
                },
            }),
            send: jest.fn(request => {
                if (request.forget) return Promise.resolve({});
                const symbol = String(request.ticks_history);
                return Promise.resolve({
                    req_id: request.req_id,
                    pip_size: 2,
                    history: {
                        times: Array.from({ length: 1_000 }, (_, index) => index + 1),
                        prices: Array.from({ length: 1_000 }, () => '100.01'),
                    },
                    subscription: { id: `sub-${symbol}` },
                });
            }),
        };

        const stop = subscribeToEvenOddStrategy3Ticks({
            api,
            symbols: DERIV_CONTINUOUS_VOLATILITIES,
            onHistory: history,
            onTick: tick,
            onStatus: status,
        });

        jest.advanceTimersByTime(700);
        await Promise.resolve();
        await Promise.resolve();

        const historyRequests = (api.send as jest.Mock).mock.calls
            .map(([request]) => request)
            .filter(request => request.ticks_history);
        expect(historyRequests).toHaveLength(DERIV_CONTINUOUS_VOLATILITIES.length);
        expect(historyRequests.every(request =>
            request.count === 1_000 &&
            request.style === 'ticks' &&
            request.subscribe === 1,
        )).toBe(true);
        expect(history).toHaveBeenCalledTimes(DERIV_CONTINUOUS_VOLATILITIES.length);
        expect(history.mock.calls[0][1]).toHaveLength(1_000);
        expect(history.mock.calls[0][2]).toBe(2);

        listener?.({
            msg_type: 'tick',
            tick: { symbol: DERIV_CONTINUOUS_VOLATILITIES[0].code, epoch: 1_001, quote: '100.02' },
            subscription: { id: `sub-${DERIV_CONTINUOUS_VOLATILITIES[0].code}` },
        });
        expect(tick).toHaveBeenCalledWith(
            DERIV_CONTINUOUS_VOLATILITIES[0].code,
            { epoch: 1_001, quote: '100.02' },
            2,
        );

        stop();
        expect(status).toHaveBeenCalledWith(DERIV_CONTINUOUS_VOLATILITIES[0].code, 'live');
    });
});

