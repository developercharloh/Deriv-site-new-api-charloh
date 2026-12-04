import getBotInterface from '../BotInterface';
import getTicksInterface from '../TicksInterface';
import Interface from '../index';
import Interpreter from '../../utils/interpreter';

jest.mock('../index', () => ({
    __esModule: true,
    default: jest.fn(),
}));

const runEvenOddGate = async (gateResult: boolean) => {
    const checkGate = jest.fn().mockResolvedValue(gateResult);
    const purchase = jest.fn().mockResolvedValue(true);
    const tradeEngine = {
        checkEvenOddStrikeEagleVirtualHook: checkGate,
        purchase,
    };
    const botInterface = {
        ...getBotInterface(tradeEngine as any),
        getTicksInterface: getTicksInterface(tradeEngine as any),
        alert: jest.fn(),
        prompt: jest.fn(),
        sleep: jest.fn().mockResolvedValue(undefined),
        console: { log: jest.fn() },
    };

    (Interface as jest.Mock).mockReturnValue({
        tradeEngine: {},
        getInterface: () => botInterface,
    });

    const interpreter = Interpreter();
    await interpreter.run(`
        if (Bot.checkEvenOddStrikeEagleVirtualHook("A")) {
            Bot.purchase("DIGITEVEN");
        }
    `);

    expect(checkGate).toHaveBeenCalledWith('A');
    expect(purchase).toHaveBeenCalledTimes(gateResult ? 1 : 0);
};

const runOverUnderIndicatorGate = async (gateResult: boolean) => {
    const checkGate = jest.fn().mockResolvedValue(gateResult);
    const purchase = jest.fn().mockResolvedValue(true);
    const tradeEngine = {
        getOverUnderIndicatorSignal: checkGate,
        purchase,
    };
    const botInterface = {
        ...getBotInterface(tradeEngine as any),
        getTicksInterface: getTicksInterface(tradeEngine as any),
        alert: jest.fn(),
        prompt: jest.fn(),
        sleep: jest.fn().mockResolvedValue(undefined),
        console: { log: jest.fn() },
    };

    (Interface as jest.Mock).mockReturnValue({
        tradeEngine: {},
        getInterface: () => botInterface,
    });

    const interpreter = Interpreter();
    await interpreter.run(`
        if (Bot.getOverUnderIndicatorSignal("MACD_OVER_4")) {
            Bot.purchase("DIGITOVER");
        }
    `);

    expect(checkGate).toHaveBeenCalledWith('MACD_OVER_4');
    expect(purchase).toHaveBeenCalledTimes(gateResult ? 1 : 0);
};

const runEvenOddBeastGate = async (gateResult: boolean) => {
    const checkGate = jest.fn().mockResolvedValue(gateResult);
    const purchase = jest.fn().mockResolvedValue(true);
    const tradeEngine = {
        getEvenOddBeastSignal: checkGate,
        purchase,
    };
    const botInterface = {
        ...getBotInterface(tradeEngine as any),
        getTicksInterface: getTicksInterface(tradeEngine as any),
        alert: jest.fn(),
        prompt: jest.fn(),
        sleep: jest.fn().mockResolvedValue(undefined),
        console: { log: jest.fn() },
    };

    (Interface as jest.Mock).mockReturnValue({
        tradeEngine: {},
        getInterface: () => botInterface,
    });

    const interpreter = Interpreter();
    await interpreter.run(`
        if (Bot.getEvenOddBeastSignal("ODD")) {
            Bot.purchase("DIGITODD");
        }
    `);

    expect(checkGate).toHaveBeenCalledWith('ODD');
    expect(purchase).toHaveBeenCalledTimes(gateResult ? 1 : 0);
};

const runRiseFallSignalsGate = async (gateResult: boolean) => {
    const checkGate = jest.fn().mockResolvedValue(gateResult);
    const purchase = jest.fn().mockResolvedValue(true);
    const tradeEngine = {
        getRiseFallSignalsEntry: checkGate,
        purchase,
    };
    const botInterface = {
        ...getBotInterface(tradeEngine as any),
        getTicksInterface: getTicksInterface(tradeEngine as any),
        alert: jest.fn(),
        prompt: jest.fn(),
        sleep: jest.fn().mockResolvedValue(undefined),
        console: { log: jest.fn() },
    };

    (Interface as jest.Mock).mockReturnValue({
        tradeEngine: {},
        getInterface: () => botInterface,
    });

    const interpreter = Interpreter();
    await interpreter.run(`
        if (Bot.getRiseFallSignalsEntry("RISE")) {
            Bot.purchase("CALL");
        }
    `);

    expect(checkGate).toHaveBeenCalledWith('RISE');
    expect(purchase).toHaveBeenCalledTimes(gateResult ? 1 : 0);
};

describe('Even Odd Strike Eagle async virtual gate', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('does not start a real purchase while the virtual gate resolves false', async () => {
        await runEvenOddGate(false);
    });

    it('allows a real purchase only after the virtual gate resolves true', async () => {
        await runEvenOddGate(true);
    });
});

describe('Over/Under indicator async gate', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('does not purchase while the live indicator gate resolves false', async () => {
        await runOverUnderIndicatorGate(false);
    });

    it('purchases only after the live indicator gate resolves true', async () => {
        await runOverUnderIndicatorGate(true);
    });
});

describe('Even Odd Beast async signal gate', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('does not purchase before the Even Odd Beast candle analysis passes', async () => {
        await runEvenOddBeastGate(false);
    });

    it('purchases only after the Even Odd Beast signal resolves ready', async () => {
        await runEvenOddBeastGate(true);
    });
});

describe('Rise/Fall Signals async entry gate', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('does not purchase until the tick entry gate resolves ready', async () => {
        await runRiseFallSignalsGate(false);
    });

    it('purchases only after the three-tick entry gate resolves ready', async () => {
        await runRiseFallSignalsGate(true);
    });
});
