import * as strategy4 from '@/utils/even-odd-strategy-4';
import Ticks from '../Ticks';

class BaseEngine {}

const makeReadyAnalysis = (overrides = {}) => ({
    candleTime: 960,
    candleColor: 'RED',
    demaTouchesCandle: true,
    coppockDirection: 'FALLING',
    massIndexDirection: 'FALLING',
    evenConditions: true,
    oddConditions: false,
    reason: 'ready_even',
    signal: 'EVEN',
    ...overrides,
});

const makeEngine = (side: 'EVEN' | 'ODD' = 'EVEN') => {
    const Engine = Ticks(BaseEngine as any);
    const engine: any = new Engine();
    let epoch = 960;
    engine.symbol = '1HZ25V';
    engine.latestTick = { epoch, quote: '100.01' };
    engine.$scope = { stopped: false, ticksService: { request: jest.fn().mockResolvedValue([]) } };
    engine.getPurchaseConditionTick = jest.fn(() => epoch);
    engine.getPipSize = jest.fn(() => 2);
    engine.getActiveContractIds = jest.fn(() => []);

    const enterWithDigit = (digit: number) => {
        epoch += 1;
        engine.latestTick = { epoch, quote: `100.0${digit}` };
        return engine.getEvenOddBeastSignal(side, 'STRATEGY_4');
    };
    return { engine, enterWithDigit };
};

describe('Even Odd Strategy 4 bot entry', () => {
    afterEach(() => jest.restoreAllMocks());

    it('waits for OOE on EVEN, then repeats only while the indicator setup stays active', async () => {
        let active = true;
        const analyze = jest.spyOn(strategy4, 'analyzeEvenOddStrategy4Candles')
            .mockImplementation(() => makeReadyAnalysis({
                evenConditions: active,
                reason: active ? 'ready_even' : 'indicator_directions_not_aligned',
                signal: active ? 'EVEN' : 'WAIT',
            }) as any);
        const { engine, enterWithDigit } = makeEngine('EVEN');

        await expect(enterWithDigit(1)).resolves.toBe(false);
        expect(engine.evenOddStrategy4ParityCount).toBe(1);
        await expect(enterWithDigit(3)).resolves.toBe(false);
        expect(engine.evenOddStrategy4ParityCount).toBe(2);
        await expect(enterWithDigit(2)).resolves.toBe(true);
        expect(engine.evenOddStrategy4ContinuousSide).toBe('EVEN');

        await expect(enterWithDigit(7)).resolves.toBe(true);
        active = false;
        await expect(enterWithDigit(5)).resolves.toBe(false);
        expect(engine.evenOddStrategy4ContinuousSide).toBeNull();
        active = true;
        await expect(enterWithDigit(1)).resolves.toBe(false);
        expect(engine.evenOddStrategy4ParityCount).toBe(1);
        expect(analyze).toHaveBeenCalled();
        expect(engine.$scope.ticksService.request).toHaveBeenCalledWith({
            symbol: '1HZ25V',
            granularity: 60,
            count: 120,
        });
    });

    it('mirrors the required EEO pattern for ODD', async () => {
        jest.spyOn(strategy4, 'analyzeEvenOddStrategy4Candles')
            .mockImplementation(() => makeReadyAnalysis({
                candleColor: 'GREEN',
                coppockDirection: 'RISING',
                massIndexDirection: 'FALLING',
                evenConditions: false,
                oddConditions: true,
                reason: 'ready_odd',
                signal: 'ODD',
            }) as any);
        const { enterWithDigit } = makeEngine('ODD');

        await expect(enterWithDigit(2)).resolves.toBe(false);
        await expect(enterWithDigit(4)).resolves.toBe(false);
        await expect(enterWithDigit(7)).resolves.toBe(true);
    });

    it('does not start a parity pattern when the indicator setup is inactive', async () => {
        jest.spyOn(strategy4, 'analyzeEvenOddStrategy4Candles')
            .mockImplementation(() => makeReadyAnalysis({
                evenConditions: false,
                reason: 'indicator_directions_not_aligned',
                signal: 'WAIT',
            }) as any);
        const { engine, enterWithDigit } = makeEngine('EVEN');

        await expect(enterWithDigit(1)).resolves.toBe(false);
        await expect(enterWithDigit(3)).resolves.toBe(false);
        expect(engine.evenOddStrategy4ParityCount).toBe(0);
        expect(engine.evenOddStrategy4ContinuousSide).toBeNull();
    });

    it('does not authorize a pending entry after the bot has been stopped', async () => {
        jest.spyOn(strategy4, 'analyzeEvenOddStrategy4Candles')
            .mockImplementation(() => makeReadyAnalysis() as any);
        let resolveCandles: (candles: unknown[]) => void = () => undefined;
        const candleRequest = new Promise<unknown[]>(resolve => { resolveCandles = resolve; });
        const { engine } = makeEngine('EVEN');
        engine.$scope.ticksService.request = jest.fn(() => candleRequest);

        const pendingEntry = engine.getEvenOddBeastSignal('EVEN', 'STRATEGY_4');
        await Promise.resolve();
        engine.$scope.stopped = true;
        resolveCandles([]);

        await expect(pendingEntry).resolves.toBe(false);
        expect(engine.evenOddStrategy4ContinuousSide).toBeNull();
        expect(engine.evenOddStrategy4ParityCount).toBe(0);
    });
});
