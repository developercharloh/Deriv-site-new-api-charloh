import * as strategy2 from '@/utils/even-odd-strategy-2';
import Ticks from '../Ticks';

class BaseEngine {}

const makeReadyAnalysis = (overrides = {}) => ({
    candleTime: 960,
    rsiZone: '45-55',
    runCap: 2,
    evenConditions: true,
    oddConditions: false,
    reason: 'ready_even',
    ...overrides,
});

describe('Even Odd Strategy 2 bot entry', () => {
    afterEach(() => jest.restoreAllMocks());

    it('requires OOE once, then buys continuously up to the active RSI-zone run cap', async () => {
        const analyze = jest.spyOn(strategy2, 'analyzeEvenOddStrategy2Candles')
            .mockImplementation(() => makeReadyAnalysis() as any);
        const Engine = Ticks(BaseEngine as any);
        const engine: any = new Engine();
        let epoch = 960;
        let activeContractIds: number[] = [];
        engine.symbol = '1HZ25V';
        engine.latestTick = { epoch, quote: '100.01' };
        engine.$scope = { ticksService: { request: jest.fn().mockResolvedValue([]) } };
        engine.getPurchaseConditionTick = jest.fn(() => epoch);
        engine.getPipSize = jest.fn(() => 2);
        engine.getActiveContractIds = jest.fn(() => activeContractIds);

        const enterWithDigit = async (digit: number) => {
            epoch += 1;
            engine.latestTick = { epoch, quote: `100.0${digit}` };
            return engine.getEvenOddBeastSignal('EVEN', 'STRATEGY_2');
        };

        await expect(enterWithDigit(1)).resolves.toBe(false);
        expect(engine.evenOddStrategy2ParityCount).toBe(1);
        await expect(enterWithDigit(3)).resolves.toBe(false);
        expect(engine.evenOddStrategy2ParityCount).toBe(2);
        await expect(enterWithDigit(2)).resolves.toBe(true);
        expect(engine.evenOddStrategy2RunCount).toBe(1);
        expect(engine.evenOddStrategy2ContinuousSide).toBe('EVEN');

        activeContractIds = [123];
        await expect(enterWithDigit(7)).resolves.toBe(false);
        expect(engine.evenOddStrategy2ContinuousSide).toBe('EVEN');

        activeContractIds = [];
        await expect(enterWithDigit(7)).resolves.toBe(true);
        expect(engine.evenOddStrategy2RunCount).toBe(2);
        await expect(enterWithDigit(1)).resolves.toBe(false);
        expect(engine.evenOddStrategy2RunCount).toBe(2);
        expect(analyze).toHaveBeenCalled();
        expect(engine.$scope.ticksService.request).toHaveBeenCalledWith({
            symbol: '1HZ25V',
            granularity: 60,
            count: 120,
        });
    });

    it('resets the entry count when the qualifying RSI zone changes', async () => {
        const analyze = jest.spyOn(strategy2, 'analyzeEvenOddStrategy2Candles')
            .mockImplementation(() => makeReadyAnalysis({ runCap: 10 }) as any);
        const Engine = Ticks(BaseEngine as any);
        const engine: any = new Engine();
        let epoch = 960;
        engine.symbol = '1HZ25V';
        engine.latestTick = { epoch, quote: '100.01' };
        engine.$scope = { ticksService: { request: jest.fn().mockResolvedValue([]) } };
        engine.getPurchaseConditionTick = jest.fn(() => epoch);
        engine.getPipSize = jest.fn(() => 2);
        engine.getActiveContractIds = jest.fn(() => []);
        engine.evenOddStrategy2RunZone = '45-55';
        engine.evenOddStrategy2RunCount = 4;
        engine.evenOddStrategy2StateSymbol = '1HZ25V';
        engine.evenOddStrategy2ContinuousSide = 'EVEN';

        analyze.mockImplementation(() => makeReadyAnalysis({
            rsiZone: '60-70',
            runCap: 5,
        }) as any);
        epoch += 1;
        engine.latestTick = { epoch, quote: '100.01' };

        await expect(engine.getEvenOddBeastSignal('EVEN', 'STRATEGY_2')).resolves.toBe(false);
        expect(engine.evenOddStrategy2RunZone).toBe('60-70');
        expect(engine.evenOddStrategy2RunCount).toBe(0);
        expect(engine.evenOddStrategy2ContinuousSide).toBeNull();
    });

    it('requires a new parity entry after the selected indicator setup turns inactive', async () => {
        let evenConditions = true;
        const analyze = jest.spyOn(strategy2, 'analyzeEvenOddStrategy2Candles')
            .mockImplementation(() => makeReadyAnalysis({
                runCap: 10,
                evenConditions,
            }) as any);
        const Engine = Ticks(BaseEngine as any);
        const engine: any = new Engine();
        let epoch = 960;
        engine.symbol = '1HZ25V';
        engine.latestTick = { epoch, quote: '100.01' };
        engine.$scope = { ticksService: { request: jest.fn().mockResolvedValue([]) } };
        engine.getPurchaseConditionTick = jest.fn(() => epoch);
        engine.getPipSize = jest.fn(() => 2);
        engine.getActiveContractIds = jest.fn(() => []);

        const enterWithDigit = async (digit: number) => {
            epoch += 1;
            engine.latestTick = { epoch, quote: `100.0${digit}` };
            return engine.getEvenOddBeastSignal('EVEN', 'STRATEGY_2');
        };

        await expect(enterWithDigit(1)).resolves.toBe(false);
        await expect(enterWithDigit(3)).resolves.toBe(false);
        await expect(enterWithDigit(2)).resolves.toBe(true);
        expect(engine.evenOddStrategy2ContinuousSide).toBe('EVEN');

        evenConditions = false;
        await expect(enterWithDigit(7)).resolves.toBe(false);
        expect(engine.evenOddStrategy2ContinuousSide).toBeNull();

        evenConditions = true;
        await expect(enterWithDigit(7)).resolves.toBe(false);
        expect(engine.evenOddStrategy2ParityCount).toBe(1);
        expect(engine.evenOddStrategy2RunCount).toBe(1);
        expect(analyze).toHaveBeenCalled();
    });

    it('does not authorize a pending entry after the bot has been stopped', async () => {
        const analyze = jest.spyOn(strategy2, 'analyzeEvenOddStrategy2Candles')
            .mockImplementation(() => makeReadyAnalysis() as any);
        let resolveCandles: (candles: unknown[]) => void = () => undefined;
        const candleRequest = new Promise<unknown[]>(resolve => {
            resolveCandles = resolve;
        });
        const Engine = Ticks(BaseEngine as any);
        const engine: any = new Engine();
        let epoch = 960;
        const request = jest.fn(() => candleRequest);
        engine.symbol = '1HZ25V';
        engine.latestTick = { epoch, quote: '100.01' };
        engine.$scope = { stopped: false, ticksService: { request } };
        engine.getPurchaseConditionTick = jest.fn(() => epoch);
        engine.getPipSize = jest.fn(() => 2);
        engine.getActiveContractIds = jest.fn(() => []);

        const pendingEntry = engine.getEvenOddBeastSignal('EVEN', 'STRATEGY_2');
        await Promise.resolve();
        expect(request).toHaveBeenCalledTimes(1);

        engine.$scope.stopped = true;
        resolveCandles([]);

        await expect(pendingEntry).resolves.toBe(false);
        expect(engine.evenOddStrategy2RunCount).toBe(0);
        expect(analyze).toHaveBeenCalledTimes(1);
    });
});
