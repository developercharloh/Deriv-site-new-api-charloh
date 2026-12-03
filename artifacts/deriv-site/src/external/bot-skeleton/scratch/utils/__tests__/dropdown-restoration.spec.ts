import { restoreDropdownSelections } from '../index';

const makeField = (initialValue = '') => {
    const field: any = {
        value: initialValue,
        menuGenerator_: [],
        getValue: () => field.value,
        setValue: (value: string) => {
            field.value = value;
        },
        updateOptions: (options: string[][], config: Record<string, any> = {}) => {
            field.menuGenerator_ = options;
            const selected = options.some((option: string[]) => option[1] === config.default_value)
                ? config.default_value
                : options[0]?.[1] ?? field.value;
            field.setValue(selected);
        },
    };
    return field;
};

const makeBlock = (type: string, fields: Record<string, ReturnType<typeof makeField>>, id = type) => ({
    id,
    type,
    onchange: jest.fn(),
    getField: (name: string) => fields[name],
    getFieldValue: (name: string) => fields[name]?.getValue(),
});

describe('Blockly dropdown restoration', () => {
    beforeEach(() => {
        (window as any).__DBOT_LOADING_XML = false;
        (window as any).Blockly = { Events: { BLOCK_CHANGE: 'change' } };
    });

    afterEach(() => {
        delete (window as any).__DBOT_LOADING_XML;
        delete (window as any).Blockly;
    });

    it('restores saved market, trade, contract, duration, and purchase choices in dependency order', async () => {
        const marketBlock = makeBlock('trade_definition_market', {
            MARKET_LIST: makeField(),
            SUBMARKET_LIST: makeField(),
            SYMBOL_LIST: makeField(),
        });
        const tradeTypeBlock = makeBlock('trade_definition_tradetype', {
            TRADETYPECAT_LIST: makeField(),
            TRADETYPE_LIST: makeField(),
        });
        const contractTypeBlock = makeBlock('trade_definition_contracttype', {
            TYPE_LIST: makeField(),
        });
        const durationBlock = makeBlock('trade_definition_tradeoptions', {
            DURATIONTYPE_LIST: makeField(),
        });
        const purchaseBlock = makeBlock('apollo_purchase2', {
            PURCHASE_LIST: makeField(),
        });
        const blocks = [marketBlock, tradeTypeBlock, contractTypeBlock, durationBlock, purchaseBlock];
        const workspace = { getAllBlocks: () => blocks };
        const activeSymbols = {
            retrieveActiveSymbols: jest.fn(async () => []),
            getMarketDropdownOptions: () => [['Derived', 'synthetic_index']],
            getSubmarketDropdownOptions: (market: string) =>
                market === 'synthetic_index' ? [['Continuous Indices', 'random_index']] : [],
            getSymbolDropdownOptions: (submarket: string) =>
                submarket === 'random_index' ? [['Volatility 10 (1s) Index', '1HZ10V']] : [],
        };
        const contractsFor = {
            getTradeTypeCategories: jest.fn(async () => [['Digits', 'digits']]),
            getTradeTypes: jest.fn(async () => [['Even/Odd', 'evenodd']]),
            getDurations: jest.fn(async () => [{ display: 'Ticks', unit: 't' }]),
        };

        const restored = await restoreDropdownSelections(
            workspace,
            {
                MARKET_LIST: ['synthetic_index'],
                SUBMARKET_LIST: ['random_index'],
                SYMBOL_LIST: ['1HZ10V'],
                TRADETYPECAT_LIST: ['digits'],
                TRADETYPE_LIST: ['evenodd'],
                TYPE_LIST: ['both'],
                DURATIONTYPE_LIST: ['t'],
                PURCHASE_LIST: ['DIGITEVEN'],
            },
            { active_symbols: activeSymbols, contracts_for: contractsFor } as any
        );

        expect(restored).toBe(true);
        expect(activeSymbols.retrieveActiveSymbols).toHaveBeenCalledTimes(1);
        expect(contractsFor.getTradeTypeCategories).toHaveBeenCalledWith(
            'synthetic_index',
            'random_index',
            '1HZ10V'
        );
        expect(contractsFor.getTradeTypes).toHaveBeenCalledWith(
            'synthetic_index',
            'random_index',
            '1HZ10V',
            'digits'
        );
        expect(marketBlock.getField('SYMBOL_LIST').getValue()).toBe('1HZ10V');
        expect(tradeTypeBlock.getField('TRADETYPECAT_LIST').getValue()).toBe('digits');
        expect(tradeTypeBlock.getField('TRADETYPE_LIST').getValue()).toBe('evenodd');
        expect(contractTypeBlock.getField('TYPE_LIST').getValue()).toBe('both');
        expect(durationBlock.getField('DURATIONTYPE_LIST').getValue()).toBe('t');
        expect(purchaseBlock.getField('PURCHASE_LIST').getValue()).toBe('DIGITEVEN');
        expect(marketBlock.onchange).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'SYMBOL_LIST', group: 'dbot-post-load' })
        );
        expect(tradeTypeBlock.onchange).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'SYMBOL_LIST', group: 'dbot-post-load' })
        );
        expect(durationBlock.selected_trade_type).toBe('evenodd');
    });

    it('reports when a saved dependent choice is missing from the available options', async () => {
        const marketBlock = makeBlock('trade_definition_market', {
            MARKET_LIST: makeField(),
            SUBMARKET_LIST: makeField(),
            SYMBOL_LIST: makeField(),
        });
        const tradeTypeBlock = makeBlock('trade_definition_tradetype', {
            TRADETYPECAT_LIST: makeField(),
            TRADETYPE_LIST: makeField(),
        });
        const workspace = { getAllBlocks: () => [marketBlock, tradeTypeBlock] };
        const activeSymbols = {
            retrieveActiveSymbols: jest.fn(async () => []),
            getMarketDropdownOptions: () => [['Derived', 'synthetic_index']],
            getSubmarketDropdownOptions: () => [['Continuous Indices', 'random_index']],
            getSymbolDropdownOptions: () => [['Volatility 10 (1s) Index', '1HZ10V']],
        };
        const contractsFor = {
            getTradeTypeCategories: jest.fn(async () => [['Digits', 'digits']]),
            getTradeTypes: jest.fn(async () => [['Even/Odd', 'evenodd']]),
            getDurations: jest.fn(async () => [{ display: 'Ticks', unit: 't' }]),
        };

        await expect(
            restoreDropdownSelections(
                workspace,
                {
                    MARKET_LIST: ['synthetic_index'],
                    SUBMARKET_LIST: ['random_index'],
                    SYMBOL_LIST: ['1HZ10V'],
                    TRADETYPECAT_LIST: ['digits'],
                    TRADETYPE_LIST: ['missing-trade-type'],
                },
                { active_symbols: activeSymbols, contracts_for: contractsFor } as any
            )
        ).resolves.toBe(false);
    });

    it('stops waiting when broker dropdown data does not arrive', async () => {
        jest.useFakeTimers();
        const marketBlock = makeBlock('trade_definition_market', {
            MARKET_LIST: makeField(),
            SUBMARKET_LIST: makeField(),
            SYMBOL_LIST: makeField(),
        });
        const tradeTypeBlock = makeBlock('trade_definition_tradetype', {
            TRADETYPECAT_LIST: makeField(),
            TRADETYPE_LIST: makeField(),
        });
        const activeSymbols = {
            retrieveActiveSymbols: jest.fn(async () => []),
            getMarketDropdownOptions: () => [['Derived', 'synthetic_index']],
            getSubmarketDropdownOptions: () => [['Continuous Indices', 'random_index']],
            getSymbolDropdownOptions: () => [['Volatility 10 (1s) Index', '1HZ10V']],
        };
        const contractsFor = {
            getTradeTypeCategories: jest.fn(() => new Promise(() => undefined)),
            getTradeTypes: jest.fn(async () => [['Even/Odd', 'evenodd']]),
            getDurations: jest.fn(async () => [{ display: 'Ticks', unit: 't' }]),
        };
        const logSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

        try {
            const restoration = restoreDropdownSelections(
                { getAllBlocks: () => [marketBlock, tradeTypeBlock] },
                {
                    MARKET_LIST: ['synthetic_index'],
                    SUBMARKET_LIST: ['random_index'],
                    SYMBOL_LIST: ['1HZ10V'],
                    TRADETYPECAT_LIST: ['digits'],
                    TRADETYPE_LIST: ['evenodd'],
                },
                { active_symbols: activeSymbols, contracts_for: contractsFor } as any
            );

            await Promise.resolve();
            await Promise.resolve();
            await jest.advanceTimersByTimeAsync(12_000);
            await expect(restoration).resolves.toBe(false);
            expect(contractsFor.getTradeTypeCategories).toHaveBeenCalledTimes(1);
        } finally {
            logSpy.mockRestore();
            jest.useRealTimers();
        }
    });
});
