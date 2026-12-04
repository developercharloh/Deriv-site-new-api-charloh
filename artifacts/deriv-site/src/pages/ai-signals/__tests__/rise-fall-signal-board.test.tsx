import { act, fireEvent, render, screen } from '@testing-library/react';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { useApiBase } from '@/hooks/useApiBase';
import { RiseFallSignalBoard } from '../rise-fall-signal-board';

jest.mock('@/hooks/useApiBase', () => ({
    useApiBase: jest.fn(),
}));

jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({
    api_base: { api: null },
}));

describe('Rise/Fall strategy selector', () => {
    let listeners: Set<(message: unknown) => void>;
    let send: jest.Mock;

    beforeEach(() => {
        jest.useFakeTimers();
        listeners = new Set();
        send = jest.fn(() => Promise.resolve({}));
        (api_base as any).api = {
            send,
            onMessage: () => ({
                subscribe: (callback: (message: unknown) => void) => {
                    listeners.add(callback);
                    return { unsubscribe: () => listeners.delete(callback) };
                },
            }),
        };
        (useApiBase as jest.Mock).mockReturnValue({ connectionStatus: 'closed' });
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('starts on Strategy 1 and switches the board rules to Strategy 2', () => {
        render(
            <RiseFallSignalBoard
                active
                onToggle={jest.fn()}
                maintenanceActive={false}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Rise / Fall · Strategy 1' })).toBeInTheDocument();
        expect(screen.getByTestId('select-rise-fall-strategy')).toHaveValue('1');
        expect(screen.getByText(/HMA 9/)).toBeInTheDocument();

        fireEvent.change(screen.getByTestId('select-rise-fall-strategy'), { target: { value: '2' } });

        expect(screen.getByRole('heading', { name: 'Rise / Fall · Strategy 2' })).toBeInTheDocument();
        expect(screen.getByText(/KST above its signal line by more than 4 points/)).toBeInTheDocument();
        expect(screen.getByText(/Connors RSI above 50/)).toBeInTheDocument();
        expect(screen.getByTestId('strategy-2-live-diagnostics')).toBeInTheDocument();
        expect(screen.getAllByText('Reconnecting to market feed')).toHaveLength(13);
    });

    it('shows a Strategy 2 READY card when a fresh candle passes all four checks', async () => {
        (useApiBase as jest.Mock).mockReturnValue({ connectionStatus: 'opened' });
        const nowEpoch = Math.floor(Date.now() / 1_000);
        const currentCandleTime = Math.floor(nowEpoch / 60) * 60;
        const startTime = currentCandleTime - 159 * 60;
        const candles = Array.from({ length: 160 }, (_, index) => {
            const progress = index / 159;
            const close = 100 + 40 * progress ** 3;
            const previousProgress = Math.max(0, index - 1) / 159;
            const open = 100 + 40 * previousProgress ** 3;
            const range = 0.1 + 1.2 * progress ** 3;
            return {
                open_time: startTime + index * 60,
                open,
                high: Math.max(open, close) + range / 2,
                low: Math.min(open, close) - range / 2,
                close,
            };
        });
        const { rerender } = render(
            <RiseFallSignalBoard active onToggle={jest.fn()} maintenanceActive={false} />,
        );
        fireEvent.change(screen.getByTestId('select-rise-fall-strategy'), { target: { value: '2' } });
        await act(async () => { jest.advanceTimersByTime(1_100); });
        const requests = send.mock.calls
            .map(([request]) => request)
            .filter(request => request.ticks_history);
        expect(requests.length).toBeGreaterThan(0);

        await act(async () => {
            requests.forEach(request => {
                listeners.forEach(listener => listener({ data: {
                    msg_type: 'candles',
                    req_id: request.req_id,
                    candles: candles.slice(-120),
                    subscription: { id: `sub-${request.ticks_history}` },
                } }));
                listeners.forEach(listener => listener({ data: {
                    msg_type: 'ohlc',
                    time: currentCandleTime + 30,
                    ohlc: {
                        ...candles[candles.length - 1],
                        open_time: currentCandleTime,
                        epoch: currentCandleTime + 30,
                        symbol: request.ticks_history,
                    },
                    subscription: { id: `sub-${request.ticks_history}` },
                } }));
            });
        });

        rerender(
            <RiseFallSignalBoard active onToggle={jest.fn()} maintenanceActive={false} />,
        );
        expect(await screen.findByTestId('status-rise-fall-signal-1HZ10V')).toHaveTextContent('RISE SIGNAL · READY');
        expect(screen.queryByTestId('strategy-2-live-diagnostics')).not.toBeInTheDocument();
    });
});
