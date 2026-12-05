import { restoreDropdownSelections } from '@/external/bot-skeleton/scratch/utils';
import {
    restoreEvenOddBeastWorkspace,
    restoreEvenOddEntryScannerWorkspace,
    restoreMatchesKingWorkspaceSymbol,
} from '../bot-patch';

jest.mock('@/external/bot-skeleton/scratch/utils', () => ({
    scheduleWorkspaceReveal: jest.fn(),
    restoreDropdownSelections: jest.fn(),
}));

jest.mock('@/external/bot-skeleton/services/api/api-helpers', () => ({
    __esModule: true,
    default: { instance: {} },
}));

const makeBlock = (type: string, id: string, fields: Record<string, string> = {}) => ({
    type,
    id,
    fields: { ...fields },
    getFieldValue(field: string) {
        return this.fields[field];
    },
    setFieldValue(value: string, field: string) {
        this.fields[field] = value;
    },
    getField(field: string) {
        return Object.prototype.hasOwnProperty.call(this.fields, field) ? {
            getValue: () => this.fields[field],
            setValue: (value: string) => { this.fields[field] = value; },
            updateOptions: (options: string[][], config: { default_value: string }) => {
                const selected = options.find((option) => option[1] === config.default_value) ?? options[0];
                if (selected) this.fields[field] = selected[1];
            },
        } : null;
    },
});

const makeWorkspace = (purchaseType: string, entryMode = 'LOCKED', side = 'ODD') => {
    const blocks = [
        makeBlock('trade_definition_market', 'market', {
            MARKET_LIST: '',
            SUBMARKET_LIST: '',
            SYMBOL_LIST: '',
        }),
        makeBlock('trade_definition_tradetype', 'trade-type', {
            TRADETYPECAT_LIST: '',
            TRADETYPE_LIST: '',
        }),
        makeBlock('trade_definition_contracttype', 'contract-type', { TYPE_LIST: '' }),
        makeBlock('trade_definition_tradeoptions', 'duration', { DURATIONTYPE_LIST: '' }),
        makeBlock('apollo_purchase2', 'purchase', { PURCHASE_LIST: purchaseType }),
        makeBlock('eob_signal', 'eob_even_signal', { SIDE: side, MODE: entryMode }),
    ];
    return {
        getAllBlocks: () => blocks,
        getBlockById: (id: string) => blocks.find(block => block.id === id),
    };
};

describe('fast AI signal bot dropdown restoration', () => {
    beforeEach(() => {
        (window as any).Blockly = { Events: {} };
        (window as any).__DBOT_LOADING_XML = true;
        jest.clearAllMocks();
    });

    it('restores Even Odd Beast settings without waiting for API dropdown hydration', async () => {
        const workspace = makeWorkspace('DIGITODD');

        await restoreEvenOddBeastWorkspace(workspace, '1HZ30V', 'ODD', {
            PURCHASE_LIST: ['DIGITODD'],
        });

        expect(restoreDropdownSelections).not.toHaveBeenCalled();
        expect(workspace.getAllBlocks()[0].fields).toEqual({
            MARKET_LIST: 'synthetic_index',
            SUBMARKET_LIST: 'random_index',
            SYMBOL_LIST: '1HZ30V',
        });
        expect(workspace.getBlockById('eob_even_signal')?.fields).toEqual({
            SIDE: 'ODD',
            MODE: 'LOCKED',
        });
        expect(workspace.getAllBlocks()[4].fields.PURCHASE_LIST).toBe('DIGITODD');
    });

    it('preserves Strategy 2 entry mode while restoring the signal settings', async () => {
        const workspace = makeWorkspace('DIGITEVEN', 'STRATEGY_2', 'EVEN');

        await restoreEvenOddBeastWorkspace(
            workspace,
            '1HZ30V',
            'EVEN',
            { PURCHASE_LIST: ['DIGITEVEN'] },
            'STRATEGY_2',
        );

        expect(workspace.getBlockById('eob_even_signal')?.fields).toEqual({
            SIDE: 'EVEN',
            MODE: 'STRATEGY_2',
        });
        expect(workspace.getAllBlocks()[4].fields.PURCHASE_LIST).toBe('DIGITEVEN');
    });

    it('preserves Strategy 4 entry mode while restoring the signal settings', async () => {
        const workspace = makeWorkspace('DIGITODD', 'STRATEGY_4', 'ODD');

        await restoreEvenOddBeastWorkspace(
            workspace,
            '1HZ30V',
            'ODD',
            { PURCHASE_LIST: ['DIGITODD'] },
            'STRATEGY_4',
        );

        expect(workspace.getBlockById('eob_even_signal')?.fields).toEqual({
            SIDE: 'ODD',
            MODE: 'STRATEGY_4',
        });
        expect(workspace.getAllBlocks()[4].fields.PURCHASE_LIST).toBe('DIGITODD');
    });

    it('restores Bot #11 to the selected continuous market and parity', async () => {
        const workspace = makeWorkspace('DIGITEVEN');

        await restoreEvenOddEntryScannerWorkspace(
            workspace,
            '1HZ30V',
            'ODD',
            { PURCHASE_LIST: ['DIGITEVEN'] },
        );

        expect(workspace.getAllBlocks()[0].fields).toEqual({
            MARKET_LIST: 'synthetic_index',
            SUBMARKET_LIST: 'random_index',
            SYMBOL_LIST: '1HZ30V',
        });
        expect(workspace.getAllBlocks()[1].fields).toEqual({
            TRADETYPECAT_LIST: 'digits',
            TRADETYPE_LIST: 'evenodd',
        });
        expect(workspace.getAllBlocks()[2].fields.TYPE_LIST).toBe('both');
        expect(workspace.getAllBlocks()[4].fields.PURCHASE_LIST).toBe('DIGITODD');
    });

    it('restores Matches King settings synchronously under the XML import guard', async () => {
        const workspace = makeWorkspace('DIGITMATCH');

        await restoreMatchesKingWorkspaceSymbol(workspace, '1HZ90V');

        expect(restoreDropdownSelections).not.toHaveBeenCalled();
        expect(workspace.getAllBlocks()[0].fields.SYMBOL_LIST).toBe('1HZ90V');
        expect(workspace.getAllBlocks()[1].fields.TRADETYPE_LIST).toBe('matchesdiffers');
        expect(workspace.getAllBlocks()[2].fields.TYPE_LIST).toBe('DIGITMATCH');
    });
});
