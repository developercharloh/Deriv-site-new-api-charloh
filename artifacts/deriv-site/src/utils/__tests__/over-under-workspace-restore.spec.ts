import { restoreDropdownSelections } from '@/external/bot-skeleton/scratch/utils';
import { restoreOverUnderWorkspaceSymbol, runOverUnderSecretWeapon } from '../bot-patch';

jest.mock('@/external/bot-skeleton/scratch/utils', () => ({
    scheduleWorkspaceReveal: jest.fn(),
    restoreDropdownSelections: jest.fn(async (workspace: any, selections: Record<string, string[]>) => {
        const blocks = workspace.getAllBlocks(true);
        const set = (type: string, field: string, value: string) => {
            blocks.find((block: any) => block.type === type)?.setFieldValue(value, field);
        };
        set('trade_definition_market', 'MARKET_LIST', selections.MARKET_LIST[0]);
        set('trade_definition_market', 'SUBMARKET_LIST', selections.SUBMARKET_LIST[0]);
        set('trade_definition_market', 'SYMBOL_LIST', selections.SYMBOL_LIST[0]);
        set('trade_definition_tradetype', 'TRADETYPECAT_LIST', selections.TRADETYPECAT_LIST[0]);
        set('trade_definition_tradetype', 'TRADETYPE_LIST', selections.TRADETYPE_LIST[0]);
        set('trade_definition_contracttype', 'TYPE_LIST', selections.TYPE_LIST[0]);
        set('trade_definition_tradeoptions', 'DURATIONTYPE_LIST', selections.DURATIONTYPE_LIST[0]);
        selections.PURCHASE_LIST.forEach((type, index) => {
            blocks.filter((block: any) => block.getField('PURCHASE_LIST'))[index]
                ?.setFieldValue(type, 'PURCHASE_LIST');
        });
    }),
}));

jest.mock('@/external/bot-skeleton/services/api/api-helpers', () => ({
    __esModule: true,
    default: { instance: {} },
}));

const makeBlock = (type: string, fields: Record<string, string> = {}) => ({
    type,
    fields: { ...fields },
    getFieldValue(field: string) {
        return this.fields[field];
    },
    setFieldValue(value: string, field: string) {
        this.fields[field] = value;
    },
    getField(field: string) {
        return Object.hasOwn(this.fields, field) ? {
            getValue: () => this.fields[field],
            setValue: (value: string) => { this.fields[field] = value; },
            updateOptions: (options: string[][], config: { default_value: string }) => {
                const selected = options.find((option) => option[1] === config.default_value) ?? options[0];
                if (selected) this.fields[field] = selected[1];
            },
        } : null;
    },
});

const makeWorkspace = (fieldsRestored = false) => {
    const blocks = [
        makeBlock('trade_definition_market', {
            MARKET_LIST: fieldsRestored ? 'synthetic_index' : '',
            SUBMARKET_LIST: fieldsRestored ? 'random_index' : '',
            SYMBOL_LIST: fieldsRestored ? '1HZ10V' : '',
        }),
        makeBlock('trade_definition_tradetype', {
            TRADETYPECAT_LIST: fieldsRestored ? 'digits' : '',
            TRADETYPE_LIST: fieldsRestored ? 'overunder' : '',
        }),
        makeBlock('trade_definition_contracttype', { TYPE_LIST: fieldsRestored ? 'both' : '' }),
        makeBlock('trade_definition_tradeoptions', { DURATIONTYPE_LIST: fieldsRestored ? 't' : '' }),
        makeBlock('purchase', { PURCHASE_LIST: '' }),
        makeBlock('purchase', { PURCHASE_LIST: '' }),
    ];
    return { getAllBlocks: () => blocks };
};

describe('bot #21 dropdown restoration', () => {
    beforeEach(() => {
        (window as any).Blockly = { Events: {} };
        jest.clearAllMocks();
    });

    it('restores and validates every dependent field synchronously before #21 runs', async () => {
        const workspace = makeWorkspace();
        await restoreOverUnderWorkspaceSymbol(workspace, '1HZ10V', {
            SYMBOL_LIST: ['1HZ10V'],
            TRADETYPECAT_LIST: ['digits'],
            TRADETYPE_LIST: ['overunder'],
            TYPE_LIST: ['both'],
            DURATIONTYPE_LIST: ['t'],
            PURCHASE_LIST: ['DIGITOVER', 'DIGITUNDER'],
        });

        expect(restoreDropdownSelections).not.toHaveBeenCalled();
        expect(workspace.getAllBlocks(true)[0].fields).toMatchObject({
            MARKET_LIST: 'synthetic_index',
            SUBMARKET_LIST: 'random_index',
            SYMBOL_LIST: '1HZ10V',
        });
    });

    it('keeps #21 from loading when its purchase choices could not be restored', async () => {
        const workspace = makeWorkspace(true);
        workspace.getAllBlocks(true).pop();

        await expect(restoreOverUnderWorkspaceSymbol(workspace, '1HZ10V'))
            .rejects.toThrow('did not restore #21’s Over and Under purchase choices');
    });

    it('starts through DBot’s normal Run handler and reports a blocked start', async () => {
        const runPanel = {
            is_running: false,
            core: { client: { is_logged_in: true } },
            onRunButtonClick: jest.fn(async () => {
                runPanel.is_running = true;
            }),
        };
        await runOverUnderSecretWeapon(runPanel);
        expect(runPanel.onRunButtonClick).toHaveBeenCalledTimes(1);

        await expect(runOverUnderSecretWeapon({
            is_running: false,
            core: { client: { is_logged_in: true } },
            onRunButtonClick: jest.fn(),
        })).rejects.toThrow('DBot blocked #21 from starting');

        await expect(runOverUnderSecretWeapon({
            is_running: false,
            core: { client: { is_logged_in: false } },
            onRunButtonClick: jest.fn(),
        })).rejects.toThrow('Your Deriv account is not connected to DBot');
    });
});
