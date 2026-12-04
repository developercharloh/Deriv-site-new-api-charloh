import fs from 'fs';
import path from 'path';

import * as BlocklyNamespace from 'blockly';
import * as BlocklyJavaScriptNamespace from 'blockly/javascript';
import DBotStore from '../../dbot-store';
import { modifyContextMenu } from '../../utils';
import { setWorkspaceBotTemplateIdentity } from '@/utils/bot-template-scope';
import {
    configureOverUnderBotXml,
    configureRiseFallSignalsBotXml,
    restoreRiseFallSignalsWorkspace,
} from '@/utils/bot-patch';
import { centerWorkspaceRoot, revealWorkspaceFromTop } from '../../utils/workspace-reveal';

jest.mock('../../utils', () => ({
    modifyContextMenu: jest.fn(),
    runIrreversibleEvents: (callback: () => void) => callback(),
}));

jest.mock('@deriv-com/translations', () => ({
    localize: (text: string, values: Record<string, string> = {}) =>
        text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => values[key] ?? `{{${key}}}`),
    useTranslations: () => ({
        localize: (text: string, values: Record<string, string> = {}) =>
            text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => values[key] ?? `{{${key}}}`),
        currentLang: 'EN',
    }),
    Localize: ({ i18n_default_text }: { i18n_default_text: string }) => i18n_default_text,
    getAllowedLanguages: () => ({ EN: 'English' }),
    initializeI18n: () => undefined,
}));

describe('Blockly bot template imports', () => {
    let Blockly: typeof BlocklyNamespace.default;
    let javascriptGenerator: typeof BlocklyJavaScriptNamespace.javascriptGenerator;
    const dependentFieldNames = [
        'MARKET_LIST',
        'SUBMARKET_LIST',
        'SYMBOL_LIST',
        'TRADETYPECAT_LIST',
        'TRADETYPE_LIST',
        'TYPE_LIST',
        'DURATIONTYPE_LIST',
        'PURCHASE_LIST',
    ];

    beforeAll(async () => {
        Blockly = (BlocklyNamespace.default ?? BlocklyNamespace) as typeof BlocklyNamespace.default;
        javascriptGenerator = BlocklyJavaScriptNamespace.javascriptGenerator;

        Blockly.Colours = {
            Base: {
                colour: '#4c97ff',
                colourSecondary: '#3373cc',
                colourTertiary: '#2855a6',
            },
            RootBlock: {
                colour: '#0f6b78',
                colourSecondary: '#0b4d56',
                colourTertiary: '#08343a',
            },
            Special1: {
                colour: '#8b5cf6',
                colourSecondary: '#6d28d9',
                colourTertiary: '#4c1d95',
            },
            Special2: {
                colour: '#f59e0b',
                colourSecondary: '#d97706',
                colourTertiary: '#92400e',
            },
            Special3: {
                colour: '#10b981',
                colourSecondary: '#059669',
                colourTertiary: '#047857',
            },
            Special4: {
                colour: '#ef4444',
                colourSecondary: '#dc2626',
                colourTertiary: '#991b1b',
            },
        };
        Blockly.Categories = {
            Indicators: 'Indicators',
            Before_Purchase: 'Before Purchase',
            Tick_Analysis: 'Tick Analysis',
            Logic: 'Logic',
            Text: 'Text',
            Math: 'Math',
            Lists: 'Lists',
            Variables: 'Variables',
            Functions: 'Functions',
            Advanced: 'Advanced',
            Binary: 'Binary',
            Tools: 'Tools',
            After_Purchase: 'After Purchase',
            During_Purchase: 'During Purchase',
            Trade_Definition: 'Trade Definition',
        };
        Blockly.JavaScript = {
            ...BlocklyJavaScriptNamespace,
            javascriptGenerator,
        } as typeof Blockly.JavaScript;
        window.Blockly = Blockly;
        (Blockly.Block.prototype as any).initSvg = jest.fn();
        (Blockly.Block.prototype as any).renderEfficiently = jest.fn();
        (Blockly.Block.prototype as any).queueRender = jest.fn();
        (Blockly.Block.prototype as any).getSiblings = function () {
            const siblings = [this];
            let nextBlock = this.getNextBlock();
            while (nextBlock) {
                siblings.push(nextBlock);
                nextBlock = nextBlock.getNextBlock();
            }
            return siblings;
        };
        (Blockly.Block.prototype as any).getBlocksInStatement = function (inputName: string) {
            const firstBlock = this.getInputTargetBlock(inputName);
            return firstBlock ? firstBlock.getSiblings() : [];
        };
        (Blockly.Block.prototype as any).getChildByType = function (type: string) {
            return this.getDescendants().find((block: any) => block.type === type);
        };

        await import('blockly/blocks');
        await import('../index');
    });

    const readFieldValues = (xml: Document, name: string): string[] =>
        Array.from(xml.getElementsByTagName('field'))
            .filter(field => field.getAttribute('name') === name)
            .map(field => field.textContent?.trim() ?? '');

    const removeDependentFields = (xml: Document): Document => {
        const importDom = xml.cloneNode(true) as Document;
        Array.from(importDom.getElementsByTagName('field'))
            .filter(field => dependentFieldNames.includes(field.getAttribute('name') ?? ''))
            .forEach(field => field.parentNode?.removeChild(field));
        return importDom;
    };

    const setDropdownOptions = (block: any, fieldName: string, options: string[][], value: string): void => {
        const field = block.getField(fieldName);
        field.menuGenerator_ = options;
        field.setValue(value);
    };

    const restoreDependentSelections = (workspace: BlocklyNamespace.Workspace): void => {
        const marketBlock = workspace.getBlockById('td_mkt');
        const tradeTypeBlock = workspace.getBlockById('td_tt');
        const contractTypeBlock = workspace.getBlockById('td_ct');
        const durationBlock = workspace.getBlockById('td_opts');

        expect(marketBlock).toBeDefined();
        expect(tradeTypeBlock).toBeDefined();
        expect(contractTypeBlock).toBeDefined();
        expect(durationBlock).toBeDefined();

        // These options represent the active-symbol response used by the editor.
        // Restore each child only after its parent options have been hydrated.
        setDropdownOptions(marketBlock, 'MARKET_LIST', [['Synthetic Indices', 'synthetic_index']], 'synthetic_index');
        setDropdownOptions(
            marketBlock,
            'SUBMARKET_LIST',
            [['Random Indices', 'random_index']],
            'random_index'
        );
        setDropdownOptions(
            marketBlock,
            'SYMBOL_LIST',
            [['Volatility 100 (1s) Index', '1HZ100V']],
            '1HZ100V'
        );
        setDropdownOptions(tradeTypeBlock, 'TRADETYPECAT_LIST', [['Rise/Fall', 'callput']], 'callput');
        setDropdownOptions(tradeTypeBlock, 'TRADETYPE_LIST', [['Rise/Fall', 'callput']], 'callput');

        // Contracts-for supplies contract type and duration options after the
        // trade type has been restored. Purchase options depend on both values.
        setDropdownOptions(contractTypeBlock, 'TYPE_LIST', [['Both', 'both']], 'both');
        setDropdownOptions(durationBlock, 'DURATIONTYPE_LIST', [['Ticks', 't']], 't');
        workspace
            .getAllBlocks(false)
            .filter(block => block.type === 'purchase' || block.type === 'payout')
            .forEach(block => {
                setDropdownOptions(
                    block,
                    'PURCHASE_LIST',
                    [
                        ['Rise', 'CALL'],
                        ['Fall', 'PUT'],
                    ],
                    block.id === 'bp_put' || block.id === 'bp_direct_put_purchase' ? 'PUT' : 'CALL'
                );
            });
    };

    it('imports Smart Over 2 and generates the gated recovery purchase', () => {
        const xmlPath = path.resolve(__dirname, '../../../../../../public/bots/Smart_Over_2_Bot.xml');
        const xmlText = fs.readFileSync(xmlPath, 'utf8');
        const sourceDom = Blockly.utils.xml.textToDom(xmlText);
        const importDom = removeDependentFields(sourceDom);

        const workspace = new Blockly.Workspace();
        window.Blockly.derivWorkspace = workspace;
        expect(() => Blockly.Xml.domToWorkspace(importDom, workspace)).not.toThrow();

        const marketBlock = workspace.getBlockById('smart_over2_market');
        const tradeTypeBlock = workspace.getBlockById('smart_over2_trade_type');
        const contractTypeBlock = workspace.getBlockById('smart_over2_contract_type');
        const durationBlock = workspace.getBlockById('smart_over2_trade_options');
        const purchaseBlock = workspace.getBlockById('smart_over2_purchase');
        const restartOnErrorBlock = workspace.getBlockById('smart_over2_restart_on_error');
        expect(marketBlock).toBeDefined();
        expect(tradeTypeBlock).toBeDefined();
        expect(contractTypeBlock).toBeDefined();
        expect(durationBlock).toBeDefined();
        expect(purchaseBlock).toBeDefined();
        expect(restartOnErrorBlock?.getFieldValue('RESTARTONERROR')).toBe('TRUE');

        setDropdownOptions(marketBlock, 'MARKET_LIST', [['Synthetic Indices', 'synthetic_index']], 'synthetic_index');
        setDropdownOptions(marketBlock, 'SUBMARKET_LIST', [['Random Indices', 'random_index']], 'random_index');
        setDropdownOptions(marketBlock, 'SYMBOL_LIST', [['Volatility 50 (1s)', '1HZ50V']], '1HZ50V');
        setDropdownOptions(tradeTypeBlock, 'TRADETYPECAT_LIST', [['Digits', 'digits']], 'digits');
        setDropdownOptions(tradeTypeBlock, 'TRADETYPE_LIST', [['Over/Under', 'overunder']], 'overunder');
        setDropdownOptions(contractTypeBlock, 'TYPE_LIST', [['Both', 'both']], 'both');
        setDropdownOptions(durationBlock, 'DURATIONTYPE_LIST', [['Ticks', 't']], 't');

        const gate = workspace.getBlockById('smart_over2_recovery_gate');
        expect(gate).toBeDefined();
        expect(gate?.getInputTargetBlock('COUNT')).toBeNull();
        expect(Number(gate?.getInputTargetBlock('ANALYSIS_COUNT')?.getFieldValue('NUM'))).toBe(100);
        const settingsBlock = workspace.getBlockById('smart_over2_recovery_settings');
        expect(settingsBlock?.getFieldValue('ENTRY_DIGIT_COUNT')).toBe(4);
        expect(settingsBlock?.getFieldValue('USE_VIRTUAL_HOOK')).toBe('TRUE');

        setWorkspaceBotTemplateIdentity(workspace, 'smart-over-2');
        javascriptGenerator.init(workspace);
        (Blockly.JavaScript as any).variableDB_ = (javascriptGenerator as any).nameDB_;
        const generated = javascriptGenerator.blockToCode(
            workspace.getBlockById('smart_over2_before_purchase') as any
        );

        expect(String(generated)).toContain('Bot.checkSmartOver2Recovery(undefined, 100, "smart-over-2",');
        expect(String(generated)).toContain('Bot.purchaseSmartOver2Recovery("smart-over-2")');
        expect(String(generated)).not.toContain('DIGITUNDER');

        const previousStore = (DBotStore as any).singleton;
        (DBotStore as any).singleton = {
            client: { is_logged_in: true, loginid: 'CR_TEST', currency: 'USD' },
        };
        const statementToCode = jest
            .spyOn(javascriptGenerator as any, 'statementToCode')
            .mockReturnValue('');
        try {
            const tradeDefinitionGenerator = (javascriptGenerator as any).forBlock.trade_definition;
            const tradeDefinitionBlock = {
                id: 'legacy-smart-over2-trade-definition',
                getChildByType: (type: string) => {
                    const fields: Record<string, Record<string, string>> = {
                        trade_definition_market: { SYMBOL_LIST: '1HZ50V' },
                        trade_definition_tradetype: { TRADETYPE_LIST: 'overunder' },
                        trade_definition_contracttype: { TYPE_LIST: 'DIGITOVER' },
                        trade_definition_candleinterval: { CANDLEINTERVAL_LIST: '60' },
                        trade_definition_restartbuysell: { TIME_MACHINE_ENABLED: 'FALSE' },
                    };
                    return fields[type]
                        ? { getFieldValue: (fieldName: string) => fields[type][fieldName] }
                        : undefined;
                },
            };
            const generatedTradeDefinition = tradeDefinitionGenerator(tradeDefinitionBlock);
            expect(String(generatedTradeDefinition)).toContain('shouldRestartOnError: true');
        } finally {
            statementToCode.mockRestore();
            (DBotStore as any).singleton = previousStore;
        }

        workspace.dispose();
    });

    it('imports the master bot without the removed purchase-block gate', () => {
        const xmlPath = path.resolve(__dirname, '../../../../../../public/bots/Rise_Fall_Master_Bot.xml');
        const xmlText = fs.readFileSync(xmlPath, 'utf8');
        expect(xmlText).not.toContain('Indicators: Aroon/Ichimoku/ADX/ATR/Stoch/MACD/RSI/Bollinger');
        expect(xmlText).not.toContain('Gates: history/contract/loss/payout/session/MACD');
        const sourceDom = Blockly.utils.xml.textToDom(xmlText);
        const importDom = removeDependentFields(sourceDom);

        const workspace = new Blockly.Workspace();
        window.Blockly.derivWorkspace = workspace;
        expect(() => Blockly.Xml.domToWorkspace(importDom, workspace)).not.toThrow();

        restoreDependentSelections(workspace);
        const blockTypes = new Set(workspace.getAllBlocks(false).map(block => block.type));
        ['aroon_value', 'model_signal', 'adx_value', 'rsi_value', 'macd_value', 'purchase'].forEach(type =>
            expect(blockTypes).toContain(type)
        );
         expect(blockTypes).not.toContain('signal_confidence');
         expect(blockTypes).not.toContain('signal_confidence_gate');
        expect(blockTypes).not.toContain('adaptive_momentum_signal');
        [
            'indicator_ready',
            'no_active_contract',
            'consecutive_loss_gate',
            'payout_gate',
            'session_risk_gate',
            'model_confidence_gate',
            'models_agree',
            'atr_value',
            'ichimoku_value',
            'stochastic_value',
            'bollinger_value',
            'bollinger_squeeze',
        ].forEach(type => expect(blockTypes).not.toContain(type));

        javascriptGenerator.init(workspace);
        (Blockly.JavaScript as any).variableDB_ = (javascriptGenerator as any).nameDB_;
        const generatedBeforePurchaseCode = javascriptGenerator.blockToCode(workspace.getBlockById('bp_root') as any);
        expect(String(generatedBeforePurchaseCode)).not.toContain('undefined');
        expect(String(generatedBeforePurchaseCode)).toContain("Bot.purchase('CALL');");
        expect(String(generatedBeforePurchaseCode)).toContain("Bot.purchase('PUT');");
        expect(String(generatedBeforePurchaseCode).indexOf('Bot.scanVolatilityUntilIndicatorsPass')).toBeLessThan(
            String(generatedBeforePurchaseCode).indexOf("Bot.purchase('CALL');")
        );
        expect(workspace.getBlockById('bp_gate_if')).toBeNull();
        expect(workspace.getBlockById('bp_macd_gate')?.type).toBe('controls_if');
        expect(workspace.getBlockById('bp_volatility_selection_ready')?.type).toBe('logic_boolean');
        expect(workspace.getBlockById('bp_volatility_selection_ready')?.getFieldValue('BOOL')).toBe('TRUE');
        expect(workspace.getBlockById('bp_indicator_adx_value')?.type).toBe('adx_value');
        expect(workspace.getBlockById('bp_indicator_rsi_value')?.type).toBe('rsi_value');
        expect(workspace.getBlockById('bp_indicator_macd_value')?.type).toBe('macd_value');
         expect(workspace.getBlockById('bp_signal_confidence')).toBeNull();
         expect(workspace.getBlockById('i_conf_ticks')).toBeNull();
        expect(workspace.getBlockById('tj_start')).toBeNull();
        expect(workspace.getBlockById('bp_direct_journal_1')?.getInputTargetBlock('TEXT')?.getFieldValue('TEXT')).toBe(
            'INDICATORS | ADX: '
        );
        expect(workspace.getBlockById('bp_direct_journal_adx')?.type).toBe('text_statement');
        expect(workspace.getBlockById('bp_direct_journal_adx')?.getNextBlock()?.id).toBe(
            'bp_direct_journal_rsi_label'
        );
        expect(workspace.getBlockById('bp_direct_journal_rsi')?.type).toBe('text_statement');
        expect(workspace.getBlockById('bp_direct_journal_macd')?.type).toBe('text_statement');
        expect(workspace.getBlockById('bp_direct_journal_macd')?.getNextBlock()?.id).toBe(
            'bp_direct_journal_entry_label'
        );
        expect(workspace.getBlockById('bp_direct_journal_entry_value')?.type).toBe('logic_ternary');
        expect(workspace.getBlockById('bp_direct_journal_entry_rise')?.getFieldValue('TEXT')).toBe('BUYING RISE');
        expect(workspace.getBlockById('bp_direct_journal_entry_fall')?.getFieldValue('TEXT')).toBe('BUYING FALL');
         expect(workspace.getBlockById('ts_w1v')?.getFieldValue('TEXT')).toBe('WIN | Signal settled | Direction: ');
         expect(workspace.getBlockById('ts_l1v')?.getFieldValue('TEXT')).toBe('LOSS | Signal settled | Continuing: ');
         expect(workspace.getBlockById('ap_set_put_v')?.type).toBe('volatility_signal');
         expect(workspace.getBlockById('ap_set_call_v')?.type).toBe('volatility_signal');
         expect(workspace.getBlockById('ap_mark_flip_v')?.getFieldValue('TEXT')).toBe('no');
        expect(workspace.getBlockById('bp_direct_apply_signal')?.type).toBe('variables_set');
         expect(workspace.getBlockById('bp_apply_scanned_direction_if')?.type).toBe('controls_if');
         expect(workspace.getBlockById('bp_apply_scanned_direction')?.getFieldValue('VAR')).toBe('v_dir');
          expect(workspace.getBlockById('bp_smart_wait_for_scan')?.getFieldValue('OP')).toBe('EQ');
          expect(workspace.getBlockById('bp_smart_scan_signal')?.type).toBe('volatility_signal');
         expect(workspace.getBlockById('bp_direct_call_a')?.getFieldValue('VAR')).toBe('v_dir');
         expect(workspace.getBlockById('bp_direct_put_a')?.getFieldValue('VAR')).toBe('v_dir');
         expect(workspace.getBlockById('bp_direct_call_gate')?.type).toBe('logic_compare');
         expect(workspace.getBlockById('bp_direct_put_gate')?.type).toBe('logic_compare');
         expect(workspace.getBlockById('bp_volatility_scan')?.type).toBe('scan_volatility_until_indicators_pass');
         expect(workspace.getBlockById('bp_volatility_selection_ready')?.getFieldValue('BOOL')).toBe('TRUE');
        expect(workspace.getBlockById('i_msg')?.type).toBe('variables_set');
        expect(workspace.getBlockById('i_msg')?.getInputTargetBlock('VALUE')?.getFieldValue('TEXT')).toBe('');
        expect(workspace.getBlockById('bp_direct_call')?.type).toBe('purchase');
        expect(workspace.getBlockById('bp_direct_put_purchase')?.type).toBe('purchase');
        expect(workspace.getBlockById('ap_stake_immediate')?.type).toBe('variables_set');
        expect(workspace.getBlockById('ap_mart_mul')?.type).toBe('math_arithmetic');
        expect(workspace.getBlockById('ap_mart_mul')?.getFieldValue('OP')).toBe('MULTIPLY');
        expect(workspace.getBlockById('ap_loss_cl_inc')?.type).toBe('variables_set');
        expect(workspace.getBlockById('ap_stake_immediate')?.getNextBlock()?.id).toBe('ap_loss_cl_inc');
        expect(workspace.getBlockById('ap_loss_cl_inc')?.getNextBlock()?.id).toBe('ap_flip');
        expect(workspace.getBlockById('ap_stake_if')).toBeNull();
        expect(workspace.getBlockById('ap_stake_warm_set')).toBeNull();
        expect(workspace.getBlockById('ap_stake_cool_set')).toBeNull();

        workspace.dispose();
    });

    it('does not include Adaptive Momentum blocks in the master bot', () => {
        const xmlPath = path.resolve(__dirname, '../../../../../../public/bots/Rise_Fall_Master_Bot.xml');
        const xmlText = fs.readFileSync(xmlPath, 'utf8');
        const sourceDom = Blockly.utils.xml.textToDom(xmlText);
        const workspace = new Blockly.Workspace();

        expect(() => Blockly.Xml.domToWorkspace(removeDependentFields(sourceDom), workspace)).not.toThrow();

        expect(workspace.getBlockById('bp_adaptive_signal')).toBeNull();
        expect(workspace.getBlockById('bp_signal')).toBeNull();
        expect(workspace.getBlockById('bp_direct_journal_4v')).toBeNull();
        expect(workspace.getBlockById('ts_bp4v')).toBeNull();
        expect(workspace.getBlockById('ts_gate_skip_4v')).toBeNull();

        expect(workspace.getBlockById('bp_no_contract')).toBeNull();
        expect(workspace.getBlockById('bp_loss_gate')).toBeNull();
        expect(workspace.getBlockById('bp_payout_gate')).toBeNull();
        expect(workspace.getBlockById('bp_session_gate')).toBeNull();
        expect(workspace.getBlockById('bp_conf_gate')).toBeNull();
        expect(workspace.getBlockById('bp_models_agree')).toBeNull();

        workspace.dispose();
    });

    it('imports the reusable Adaptive Momentum preset with its safety gates', () => {
        const xmlPath = path.resolve(__dirname, '../../../../../../src/xml/adaptive_momentum.xml');
        const sourceDom = Blockly.utils.xml.textToDom(fs.readFileSync(xmlPath, 'utf8'));
        const workspace = new Blockly.Workspace();

        expect(() => Blockly.Xml.domToWorkspace(removeDependentFields(sourceDom), workspace)).not.toThrow();
        expect(workspace.getBlockById('adaptive_signal_block')?.type).toBe('adaptive_momentum_signal');
        expect(workspace.getBlockById('adaptive_no_active_contract')?.type).toBe('no_active_contract');
        expect(workspace.getBlockById('adaptive_consecutive_loss_gate')?.getInputTargetBlock('MAX_LOSSES')?.getFieldValue('NUM')).toBe(3);
        expect(workspace.getBlockById('adaptive_payout_gate')?.getInputTargetBlock('REQUIRED_WIN_RATE')?.getFieldValue('NUM')).toBe(62.5);
        expect(workspace.getBlockById('adaptive_signal_block')?.getInputTargetBlock('CONFIDENCE')?.getFieldValue('NUM')).toBe(55);

        workspace.dispose();
    });

    it('preserves saved market and contract selections after live option hydration', () => {
        const xmlPath = path.resolve(__dirname, '../../../../../../public/bots/Rise_Fall_Master_Bot.xml');
        const xmlText = fs.readFileSync(xmlPath, 'utf8');
        const sourceDom = Blockly.utils.xml.textToDom(xmlText);
        const savedSelections = Object.fromEntries(
            dependentFieldNames.map(name => [name, readFieldValues(sourceDom, name)])
        );

        // Keep the complete strategy structure, but let the focused regression
        // exercise the same post-import restoration used when API dropdowns
        // were empty at the moment Blockly created the blocks.
        const importDom = removeDependentFields(sourceDom);

        const workspace = new Blockly.Workspace();
        expect(() => Blockly.Xml.domToWorkspace(importDom, workspace)).not.toThrow();

        restoreDependentSelections(workspace);

        expect(workspace.getBlockById('td_mkt')?.getFieldValue('MARKET_LIST')).toBe(savedSelections.MARKET_LIST[0]);
        expect(workspace.getBlockById('td_mkt')?.getFieldValue('SUBMARKET_LIST')).toBe(
            savedSelections.SUBMARKET_LIST[0]
        );
        expect(workspace.getBlockById('td_mkt')?.getFieldValue('SYMBOL_LIST')).toBe(savedSelections.SYMBOL_LIST[0]);
        expect(workspace.getBlockById('td_tt')?.getFieldValue('TRADETYPECAT_LIST')).toBe(
            savedSelections.TRADETYPECAT_LIST[0]
        );
        expect(workspace.getBlockById('td_tt')?.getFieldValue('TRADETYPE_LIST')).toBe(
            savedSelections.TRADETYPE_LIST[0]
        );
        expect(workspace.getBlockById('td_ct')?.getFieldValue('TYPE_LIST')).toBe(savedSelections.TYPE_LIST[0]);
        expect(workspace.getBlockById('td_opts')?.getFieldValue('DURATIONTYPE_LIST')).toBe(
            savedSelections.DURATIONTYPE_LIST[0]
        );

        const restoredPurchases = workspace
            .getAllBlocks(false)
            .filter(block => block.type === 'purchase' || block.type === 'payout')
            .map(block => block.getFieldValue('PURCHASE_LIST'));
        expect(restoredPurchases).toEqual(savedSelections.PURCHASE_LIST);

        workspace.dispose();
    });

    it('preserves digit contract settings instead of defaulting to callput values', () => {
        const xmlPath = path.resolve(__dirname, '../../../../../../public/bots/Over_Under_Manual_Trading_Bot.xml');
        const xmlText = fs.readFileSync(xmlPath, 'utf8');
        const sourceDom = Blockly.utils.xml.textToDom(xmlText);
        const savedSelections = Object.fromEntries(
            dependentFieldNames.map(name => [name, readFieldValues(sourceDom, name)])
        );
        const importDom = removeDependentFields(sourceDom);

        const workspace = new Blockly.Workspace();
        expect(() => Blockly.Xml.domToWorkspace(importDom, workspace)).not.toThrow();

        const marketBlock = workspace.getBlockById('ou_mkt');
        const tradeTypeBlock = workspace.getBlockById('ou_tt');
        const contractTypeBlock = workspace.getBlockById('ou_ct');
        const durationBlock = workspace.getBlockById('ou_to');

        expect(marketBlock).toBeDefined();
        expect(tradeTypeBlock).toBeDefined();
        expect(contractTypeBlock).toBeDefined();
        expect(durationBlock).toBeDefined();

        // Put a different digit purchase first to ensure a default selection
        // cannot accidentally pass this regression.
        setDropdownOptions(marketBlock, 'MARKET_LIST', [['Synthetic Indices', 'synthetic_index']], 'synthetic_index');
        setDropdownOptions(
            marketBlock,
            'SUBMARKET_LIST',
            [['Random Indices', 'random_index']],
            'random_index'
        );
        setDropdownOptions(
            marketBlock,
            'SYMBOL_LIST',
            [['Volatility 75 Index', '1HZ75V']],
            '1HZ75V'
        );
        setDropdownOptions(tradeTypeBlock, 'TRADETYPECAT_LIST', [['Digits', 'digits']], 'digits');
        setDropdownOptions(tradeTypeBlock, 'TRADETYPE_LIST', [['Over/Under', 'overunder']], 'overunder');
        setDropdownOptions(contractTypeBlock, 'TYPE_LIST', [['Both', 'both']], 'both');
        setDropdownOptions(durationBlock, 'DURATIONTYPE_LIST', [['Ticks', 't']], 't');

        workspace
            .getAllBlocks(false)
            .filter(block => block.getField?.('PURCHASE_LIST'))
            .forEach((block, index) => {
                setDropdownOptions(
                    block,
                    'PURCHASE_LIST',
                    [
                        ['Under', 'DIGITUNDER'],
                        ['Over', 'DIGITOVER'],
                    ],
                    savedSelections.PURCHASE_LIST[index]
                );
            });

        expect(marketBlock?.getFieldValue('MARKET_LIST')).toBe(savedSelections.MARKET_LIST[0]);
        expect(marketBlock?.getFieldValue('SUBMARKET_LIST')).toBe(savedSelections.SUBMARKET_LIST[0]);
        expect(marketBlock?.getFieldValue('SYMBOL_LIST')).toBe(savedSelections.SYMBOL_LIST[0]);
        expect(tradeTypeBlock?.getFieldValue('TRADETYPECAT_LIST')).toBe(savedSelections.TRADETYPECAT_LIST[0]);
        expect(tradeTypeBlock?.getFieldValue('TRADETYPE_LIST')).toBe(savedSelections.TRADETYPE_LIST[0]);
        expect(contractTypeBlock?.getFieldValue('TYPE_LIST')).toBe(savedSelections.TYPE_LIST[0]);
        expect(durationBlock?.getFieldValue('DURATIONTYPE_LIST')).toBe(savedSelections.DURATIONTYPE_LIST[0]);

        const restoredPurchases = workspace
            .getAllBlocks(false)
            .filter(block => block.getField?.('PURCHASE_LIST'))
            .map(block => block.getFieldValue('PURCHASE_LIST'));
        expect(restoredPurchases).toEqual(savedSelections.PURCHASE_LIST);

        workspace.dispose();
    });

    it('keeps every mandatory root when the real startup XML is imported', () => {
        const xmlPath = path.resolve(__dirname, '../../xml/main.xml');
        const xmlText = fs.readFileSync(xmlPath, 'utf8');
        const workspace = new Blockly.Workspace();
        const hadPreviousWorkspace = Object.prototype.hasOwnProperty.call(window.Blockly, 'derivWorkspace');
        const previousWorkspace = window.Blockly.derivWorkspace;
        const hadPreviousLoadingState = Object.prototype.hasOwnProperty.call(window, '__DBOT_LOADING_XML');
        const previousLoadingState = (window as any).__DBOT_LOADING_XML;
        const previousEventGroup = Blockly.Events.getGroup();
        window.Blockly.derivWorkspace = workspace;
        (window as any).__DBOT_LOADING_XML = true;
        Blockly.Events.setGroup('dbot-load-startup-test');

        try {
            expect(() => Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(xmlText), workspace)).not.toThrow();
            expect(workspace.getTopBlocks(false).map(block => block.type).sort()).toEqual(
                ['after_purchase', 'before_purchase', 'during_purchase', 'trade_definition'].sort()
            );
            expect(workspace.getAllBlocks(false).map(block => block.type)).toEqual(
                expect.arrayContaining([
                    'trade_definition_tradeoptions',
                    'trade_definition_market',
                    'trade_definition_tradetype',
                    'trade_definition_contracttype',
                    'trade_definition_candleinterval',
                    'trade_definition_restartbuysell',
                    'trade_definition_restartonerror',
                    'before_purchase',
                    'during_purchase',
                    'after_purchase',
                ])
            );
        } finally {
            Blockly.Events.setGroup(previousEventGroup);
            if (hadPreviousLoadingState) {
                (window as any).__DBOT_LOADING_XML = previousLoadingState;
            } else {
                delete (window as any).__DBOT_LOADING_XML;
            }
            if (hadPreviousWorkspace) {
                window.Blockly.derivWorkspace = previousWorkspace;
            } else {
                delete (window.Blockly as any).derivWorkspace;
            }
            workspace.dispose();
        }
    });

    it('imports Bot #5 Even Odd Strike Eagle with its required Even/Odd strategy roots', () => {
        const catalogPath = path.resolve(__dirname, '../../../../../../src/pages/free-bots/index.tsx');
        const catalog = fs.readFileSync(catalogPath, 'utf8');
        expect(catalog).toMatch(
            /id:\s*'even-odd-strike-eagle',[\s\S]*?name:\s*'Even Odd Strike Eagle',[\s\S]*?xmlPath:\s*'\/bots\/Even_Odd_Strike_Eagle\.xml'/
        );

        const xmlPath = path.resolve(__dirname, '../../../../../../public/bots/Even_Odd_Strike_Eagle.xml');
        const xmlText = fs.readFileSync(xmlPath, 'utf8');
        const xml = Blockly.utils.xml.textToDom(xmlText);
        const workspace = new Blockly.Workspace();
        (workspace as any).setResizesEnabled = jest.fn();
        (workspace as any).resizeContents = jest.fn();
        const hadPreviousWorkspace = Object.prototype.hasOwnProperty.call(window.Blockly, 'derivWorkspace');
        const previousWorkspace = window.Blockly.derivWorkspace;
        const hadPreviousLoadingState = Object.prototype.hasOwnProperty.call(window, '__DBOT_LOADING_XML');
        const previousLoadingState = (window as any).__DBOT_LOADING_XML;
        const previousEventGroup = Blockly.Events.getGroup();
        const consoleWarn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        window.Blockly.derivWorkspace = workspace;
        (window as any).__DBOT_LOADING_XML = true;
        Blockly.Events.setGroup('dbot-load-strike-eagle-test');

        try {
            expect(() => Blockly.Xml.clearWorkspaceAndLoadFromXml(xml, workspace)).not.toThrow();

            const topTypes = workspace.getTopBlocks(false).map(block => block.type);
            expect(topTypes).toEqual(
                expect.arrayContaining([
                    'trade_definition',
                    'before_purchase',
                    'after_purchase',
                    'procedures_defnoreturn',
                ])
            );
            expect(workspace.getBlockById('eose_before_purchase')?.isCollapsed()).toBe(false);
            expect(workspace.getBlockById('eose_after_purchase')?.isCollapsed()).toBe(false);
            expect(workspace.getBlockById('eose_virtual_hook_gate')?.isCollapsed()).toBe(false);
            expect(workspace.getBlockById('eose_martingale_after_settlement')?.isCollapsed()).toBe(false);
            expect(workspace.getAllBlocks(false).map(block => block.type)).toEqual(
                expect.arrayContaining([
                    'even_odd_strike_eagle_virtual_hook_settings',
                    'even_odd_strike_eagle_virtual_hook_gate',
                    'apollo_purchase2',
                    'procedures_callnoreturn',
                ])
            );

            // Free Bots restores API-backed dropdowns after the XML guard
            // releases. Those updates use dbot-post-load so lifecycle handlers
            // must leave the mandatory trade options block intact.
            const allBlocks = workspace.getAllBlocks(false);
            const tradeOptions = allBlocks.find(
                block => block.type === 'trade_definition_tradeoptions'
            ) as any;
            const tradeType = allBlocks.find(block => block.type === 'trade_definition_tradetype');
            const tradeDefinition = allBlocks.find(block => block.type === 'trade_definition') as any;
            const beforePurchase = allBlocks.find(block => block.type === 'before_purchase') as any;
            const contractType = allBlocks.find(
                block => block.type === 'trade_definition_contracttype'
            ) as any;
            expect(tradeOptions).toBeDefined();
            expect(tradeType).toBeDefined();
            expect(tradeDefinition).toBeDefined();
            expect(beforePurchase).toBeDefined();
            expect(contractType).toBeDefined();
            (window as any).__DBOT_LOADING_XML = false;
            const contractTypeField = contractType.getField('TYPE_LIST');
            const initialContractType = contractTypeField.getValue();
            const originalUpdateContractTypeOptions = contractTypeField.updateOptions;
            const updateContractTypeOptions = jest.fn();
            contractTypeField.updateOptions = updateContractTypeOptions;
            const originalIsDragging = (workspace as any).isDragging;
            (workspace as any).isDragging = () => false;
            const enforceContractTypeLimitations = jest
                .spyOn(contractType, 'enforceLimitations')
                .mockImplementation(() => undefined);
            const getTradeOptions = jest.spyOn(tradeDefinition, 'getBlocksInStatement');
            const isBeforePurchaseCollapsed = jest
                .spyOn(beforePurchase, 'isCollapsed')
                .mockReturnValue(false);
            const updateDurationInput = jest
                .spyOn(tradeOptions, 'updateDurationInput')
                .mockImplementation(() => undefined);
            try {
                const postLoadChange = {
                    type: Blockly.Events.BLOCK_CHANGE,
                    blockId: tradeType?.id,
                    name: 'TRADETYPE_LIST',
                    group: 'dbot-post-load',
                };
                contractType.onchange({ ...postLoadChange, newValue: 'evenodd' });
                expect(updateContractTypeOptions).toHaveBeenCalledWith(
                    expect.any(Array),
                    expect.objectContaining({
                        event_group: 'dbot-post-load',
                        default_value: initialContractType,
                    })
                );
                tradeDefinition.onchange(postLoadChange);
                beforePurchase.onchange(postLoadChange);
                tradeOptions.onchange(postLoadChange);
                expect(getTradeOptions).not.toHaveBeenCalled();
                expect(isBeforePurchaseCollapsed).not.toHaveBeenCalled();
                expect(updateDurationInput).not.toHaveBeenCalled();
                expect(workspace.getAllBlocks(false).map(block => block.type)).toEqual(
                    expect.arrayContaining([
                        'trade_definition',
                        'trade_definition_tradeoptions',
                        'before_purchase',
                        'apollo_purchase2',
                    ])
                );
            } finally {
                if (originalUpdateContractTypeOptions) {
                    contractTypeField.updateOptions = originalUpdateContractTypeOptions;
                } else {
                    delete contractTypeField.updateOptions;
                }
                if (originalIsDragging) {
                    (workspace as any).isDragging = originalIsDragging;
                } else {
                    delete (workspace as any).isDragging;
                }
                enforceContractTypeLimitations.mockRestore();
                getTradeOptions.mockRestore();
                isBeforePurchaseCollapsed.mockRestore();
                updateDurationInput.mockRestore();
                (window as any).__DBOT_LOADING_XML = true;
            }

            const centerOnBlock = jest.fn();
            (workspace as any).centerOnBlock = centerOnBlock;
            expect(centerWorkspaceRoot(workspace, 'trade_definition')).toBe(true);
            expect(centerOnBlock).toHaveBeenCalledWith(tradeDefinition?.id, true);

            centerOnBlock.mockClear();
            const originalViewportWidth = window.innerWidth;
            const originalSvgResize = window.Blockly.svgResize;
            const originalWidthDescriptor = Object.getOwnPropertyDescriptor(window, 'innerWidth');
            Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
            (window.Blockly as any).svgResize = jest.fn();
            (workspace as any).scroll = jest.fn();
            (workspace as any).scrollbar = { resize: jest.fn() };
            try {
                revealWorkspaceFromTop(workspace, 'trade_definition');
                expect(centerOnBlock).not.toHaveBeenCalled();
                expect((workspace as any).scroll).toHaveBeenCalledWith(0, 0);
                expect(
                    Math.min(...workspace.getTopBlocks(false).map(block => block.getRelativeToSurfaceXY().y))
                ).toBe(24);
            } finally {
                Object.defineProperty(window, 'innerWidth', {
                    configurable: true,
                    value: originalViewportWidth,
                    ...originalWidthDescriptor,
                });
                (window.Blockly as any).svgResize = originalSvgResize;
            }
        } finally {
            consoleWarn.mockRestore();
            Blockly.Events.setGroup(previousEventGroup);
            if (hadPreviousLoadingState) {
                (window as any).__DBOT_LOADING_XML = previousLoadingState;
            } else {
                delete (window as any).__DBOT_LOADING_XML;
            }
            if (hadPreviousWorkspace) {
                window.Blockly.derivWorkspace = previousWorkspace;
            } else {
                delete (window.Blockly as any).derivWorkspace;
            }
            workspace.dispose();
        }
    });

    it('imports Even Odd Beast with both signal gates and session risk controls', () => {
        const xmlPath = path.resolve(__dirname, '../../../../../../public/bots/Even_Odd_Beast.xml');
        const xml = Blockly.utils.xml.textToDom(fs.readFileSync(xmlPath, 'utf8'));
        const workspace = new Blockly.Workspace();
        const consoleWarn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

        try {
            expect(() => Blockly.Xml.domToWorkspace(xml, workspace)).not.toThrow();

            const blockTypes = workspace.getAllBlocks(false).map(block => block.type);
            expect(blockTypes).toEqual(
                expect.arrayContaining([
                    'trade_definition',
                    'even_odd_beast_signal',
                    'apollo_purchase2',
                    'variables_set',
                    'trade_again',
                ])
            );
            expect(workspace.getBlockById('eob_even_signal')?.getFieldValue('SIDE')).toBe('EVEN');
            expect(workspace.getBlockById('eob_odd_signal')?.getFieldValue('SIDE')).toBe('ODD');
            expect(workspace.getBlockById('eob_set_stake')).toBeDefined();
            expect(workspace.getBlockById('eob_set_martingale')).toBeDefined();
            expect(workspace.getBlockById('eob_set_take_profit')).toBeDefined();
            expect(workspace.getBlockById('eob_set_stop_loss')).toBeDefined();
        } finally {
            consoleWarn.mockRestore();
            workspace.dispose();
        }
    });

    it('imports Las ET unchanged and generates its legacy purchase from the live trade prediction', () => {
        const sourceXmlPath = path.resolve(
            __dirname,
            '../../../../../../../../attached_assets/Las_ET__1791375686580.xml'
        );
        const publicXmlPath = path.resolve(__dirname, '../../../../../../public/bots/Las_ET.xml');
        const sourceXml = fs.readFileSync(sourceXmlPath);
        const publicXml = fs.readFileSync(publicXmlPath);
        expect(publicXml).toEqual(sourceXml);

        const catalogPath = path.resolve(__dirname, '../../../../../../src/pages/free-bots/index.tsx');
        const catalog = fs.readFileSync(catalogPath, 'utf8');
        expect(catalog).toMatch(
            /id:\s*'las-et',[\s\S]*?section:\s*'premium',[\s\S]*?name:\s*'Las ET',[\s\S]*?xmlPath:\s*'\/bots\/Las_ET\.xml'/
        );

        const workspace = new Blockly.Workspace();
        (workspace as any).setResizesEnabled = jest.fn();
        (workspace as any).resizeContents = jest.fn();
        const hadPreviousWorkspace = Object.prototype.hasOwnProperty.call(window.Blockly, 'derivWorkspace');
        const previousWorkspace = window.Blockly.derivWorkspace;
        const hadPreviousLoadingState = Object.prototype.hasOwnProperty.call(window, '__DBOT_LOADING_XML');
        const previousLoadingState = (window as any).__DBOT_LOADING_XML;
        const previousEventGroup = Blockly.Events.getGroup();
        window.Blockly.derivWorkspace = workspace;
        (window as any).__DBOT_LOADING_XML = true;
        Blockly.Events.setGroup('dbot-load-las-et-test');

        try {
            const xml = Blockly.utils.xml.textToDom(publicXml.toString('utf8'));
            const importDom = xml.cloneNode(true) as Document;
            Array.from(importDom.getElementsByTagName('field'))
                .filter(field => dependentFieldNames.includes(field.getAttribute('name') ?? '') && field.getAttribute('name') !== 'PURCHASE_LIST')
                .forEach(field => field.parentNode?.removeChild(field));
            expect(() => Blockly.Xml.clearWorkspaceAndLoadFromXml(importDom, workspace)).not.toThrow();

            const allBlocks = workspace.getAllBlocks(false);
            const purchaseBlock = allBlocks.find(block => block.type === 'apollo_purchase');
            const tradeOptionsBlock = allBlocks.find(block => block.type === 'trade_definition_tradeoptions');
            expect(purchaseBlock?.getFieldValue('PURCHASE_LIST')).toBe('DIGITUNDER');
            expect(tradeOptionsBlock).toBeDefined();

            javascriptGenerator.init(workspace);
            (Blockly.JavaScript as any).variableDB_ = (javascriptGenerator as any).nameDB_;
            let purchaseCode = '';
            let predictionCode = '';
            try {
                predictionCode = javascriptGenerator.valueToCode(
                    tradeOptionsBlock!,
                    'PREDICTION',
                    javascriptGenerator.ORDER_ATOMIC
                );
                purchaseCode = javascriptGenerator.blockToCode(purchaseBlock!) as string;
            } finally {
                javascriptGenerator.finish('');
            }

            expect(predictionCode).toBeTruthy();
            expect(purchaseCode).toBe(`Bot.purchase('DIGITUNDER', ${predictionCode});\n`);
        } finally {
            Blockly.Events.setGroup(previousEventGroup);
            if (hadPreviousLoadingState) {
                (window as any).__DBOT_LOADING_XML = previousLoadingState;
            } else {
                delete (window as any).__DBOT_LOADING_XML;
            }
            if (hadPreviousWorkspace) {
                window.Blockly.derivWorkspace = previousWorkspace;
            } else {
                delete (window.Blockly as any).derivWorkspace;
            }
            workspace.dispose();
        }
    });

    it('adds Even Odd Strike Eagle context-menu items only when Blockly supplies a menu array', () => {
        const modifyContextMenuMock = modifyContextMenu as jest.Mock;
        modifyContextMenuMock.mockClear();
        const workspace = new Blockly.Workspace();
        try {
            const settingsBlock = workspace.newBlock('even_odd_strike_eagle_virtual_hook_settings') as any;
            const gateBlock = workspace.newBlock('even_odd_strike_eagle_virtual_hook_gate') as any;

            expect(modifyContextMenuMock).not.toHaveBeenCalled();

            const settingsMenu: any[] = [];
            const gateMenu: any[] = [];
            expect(() => settingsBlock.customContextMenu(settingsMenu)).not.toThrow();
            expect(() => gateBlock.customContextMenu(gateMenu)).not.toThrow();
            expect(modifyContextMenuMock).toHaveBeenNthCalledWith(1, settingsMenu);
            expect(modifyContextMenuMock).toHaveBeenNthCalledWith(2, gateMenu);
        } finally {
            workspace.dispose();
        }
    });

    it('generates #21 code from its configured Over/Under template without runtime placeholders', () => {
        const xmlPath = path.resolve(__dirname, '../../../../../../public/bots/OverUnder_Signal_Bot.xml');
        const sourceXml = fs.readFileSync(xmlPath, 'utf8');
        const configured = configureOverUnderBotXml(sourceXml, {
            mode: 'MACD_OVER_5',
            barrier: 4,
            stake: 0.35,
            takeProfit: 15,
            stopLoss: 50,
            martingale: 2,
        });
        const previousWorkspace = (Blockly as any).derivWorkspace;
        const previousStore = (DBotStore as any).singleton;
        const previousLoadingState = (window as any).__DBOT_LOADING_XML;
        const workspace = new Blockly.Workspace();
        try {
            window.Blockly.derivWorkspace = workspace;
            (window as any).__DBOT_LOADING_XML = true;
            (DBotStore as any).singleton = {
                client: { is_logged_in: true, loginid: 'CR_TEST', currency: 'USD' },
            };
            const dropdownWarning = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
            try {
                Blockly.Xml.domToWorkspace(
                    Blockly.utils.xml.textToDom(new XMLSerializer().serializeToString(configured.documentElement)),
                    workspace,
                );
            } finally {
                dropdownWarning.mockRestore();
            }

            setDropdownOptions(
                workspace.getBlockById('ou_market'),
                'MARKET_LIST',
                [['Synthetic Indices', 'synthetic_index']],
                'synthetic_index',
            );
            setDropdownOptions(
                workspace.getBlockById('ou_market'),
                'SUBMARKET_LIST',
                [['Random Indices', 'random_index']],
                'random_index',
            );
            setDropdownOptions(
                workspace.getBlockById('ou_market'),
                'SYMBOL_LIST',
                [['Volatility 75 (1s) Index', '1HZ75V']],
                '1HZ75V',
            );
            setDropdownOptions(
                workspace.getBlockById('ou_tradetype'),
                'TRADETYPECAT_LIST',
                [['Digits', 'digits']],
                'digits',
            );
            setDropdownOptions(
                workspace.getBlockById('ou_tradetype'),
                'TRADETYPE_LIST',
                [['Over/Under', 'overunder']],
                'overunder',
            );
            setDropdownOptions(
                workspace.getBlockById('ou_contracttype'),
                'TYPE_LIST',
                [['Both', 'both']],
                'both',
            );
            setDropdownOptions(
                workspace.getBlockById('ou_tradeoptions'),
                'DURATIONTYPE_LIST',
                [['Ticks', 't']],
                't',
            );
            workspace.getAllBlocks(false)
                .filter(block => block.type === 'purchase')
                .forEach(block => setDropdownOptions(
                    block,
                    'PURCHASE_LIST',
                    [['Over', 'DIGITOVER'], ['Under', 'DIGITUNDER']],
                    block.id === 'ou_purchase_under' ? 'DIGITUNDER' : 'DIGITOVER',
                ));

            javascriptGenerator.init(workspace);
            (Blockly.JavaScript as any).variableDB_ = (javascriptGenerator as any).nameDB_;
            const generated = javascriptGenerator.workspaceToCode(workspace);

            expect(generated).toContain('Bot.init');
            expect(generated).toContain('"DIGITOVER","DIGITUNDER"');
            expect(generated).toContain('Bot.purchase');
            expect(generated).toContain("currency           : 'USD'");
            expect(generated).not.toContain("currency           : 'undefined'");
        } finally {
            (DBotStore as any).singleton = previousStore;
            if (previousWorkspace) {
                window.Blockly.derivWorkspace = previousWorkspace;
            } else {
                delete (window.Blockly as any).derivWorkspace;
            }
            if (previousLoadingState === undefined) {
                delete (window as any).__DBOT_LOADING_XML;
            } else {
                (window as any).__DBOT_LOADING_XML = previousLoadingState;
            }
            workspace.dispose();
        }
    });

    it.each([
        ['RISE', 'CALL'],
        ['FALL', 'PUT'],
    ])('imports Rise fall Signals V1 for %s and generates only its locked %s purchase', async (side, contract) => {
        const xmlPath = path.resolve(__dirname, '../../../../../../public/bots/Even_Odd_Beast.xml');
        const sourceXml = fs.readFileSync(xmlPath, 'utf8');
        const configured = configureRiseFallSignalsBotXml(
            new DOMParser().parseFromString(sourceXml, 'text/xml'),
            side,
            23,
        );
        const configuredDom = Blockly.utils.xml.textToDom(
            new XMLSerializer().serializeToString(configured.documentElement),
        );
        const importDom = removeDependentFields(configuredDom);
        const previousWorkspace = (Blockly as any).derivWorkspace;
        const previousLoadingState = (window as any).__DBOT_LOADING_XML;
        const workspace = new Blockly.Workspace();
        try {
            window.Blockly.derivWorkspace = workspace;
            (window as any).__DBOT_LOADING_XML = true;
            expect(() => Blockly.Xml.domToWorkspace(importDom, workspace)).not.toThrow();
            expect(workspace.getBlockById('eob_market')).not.toBeNull();
            await restoreRiseFallSignalsWorkspace(
                workspace,
                '1HZ50V',
                side,
                23,
                {
                    MARKET_LIST: ['synthetic_index'],
                    SUBMARKET_LIST: ['random_index'],
                    SYMBOL_LIST: ['1HZ50V'],
                    TRADETYPECAT_LIST: ['callput'],
                    TRADETYPE_LIST: ['callput'],
                    TYPE_LIST: [contract],
                    DURATIONTYPE_LIST: ['s'],
                    PURCHASE_LIST: [contract],
                },
            );

            const durationBlock = workspace.getAllBlocks(true)
                .find(block => block.type === 'trade_definition_tradeoptions');
            expect(durationBlock?.getFieldValue('DURATIONTYPE_LIST')).toBe('s');
            expect(durationBlock?.getInputTargetBlock('DURATION')?.getFieldValue('NUM')).toBe(1);

            javascriptGenerator.init(workspace);
            const generated = javascriptGenerator.blockToCode(
                workspace.getBlockById('eob_before_purchase') as any,
            );
            const code = Array.isArray(generated) ? generated[0] : generated;

            expect(code).toContain(`Bot.getRiseFallSignalsEntry('${side}')`);
            expect(code).toContain(`Bot.purchase('${contract}'`);
            expect(code).not.toContain(`Bot.purchase('${contract === 'CALL' ? 'PUT' : 'CALL'}'`);
        } finally {
            if (previousWorkspace) {
                window.Blockly.derivWorkspace = previousWorkspace;
            } else {
                delete (window.Blockly as any).derivWorkspace;
            }
            if (previousLoadingState === undefined) {
                delete (window as any).__DBOT_LOADING_XML;
            } else {
                (window as any).__DBOT_LOADING_XML = previousLoadingState;
            }
            workspace.dispose();
        }
    });
});
