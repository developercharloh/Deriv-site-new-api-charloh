import fs from 'fs';
import path from 'path';
import {
    getSmartOver2JournalScope,
    getSmartOver2RecoveryContractType,
    shouldShowJournalEntryForBot,
} from '@/utils/bot-template-scope';
import { BOT_XML_PATHS, botIdFromSignal } from '@/utils/bot-patch';

const catalogPath = path.resolve(__dirname, '..', 'index.tsx');
const publicBotsPath = path.resolve(__dirname, '../../../../public/bots');
const botPatchPath = path.resolve(__dirname, '../../../utils/bot-patch.ts');

const readCatalogXmlPaths = (): string[] => {
    const catalog = fs.readFileSync(catalogPath, 'utf8');
    return Array.from(catalog.matchAll(/xmlPath:\s*'([^']+)'/g), match => match[1]);
};

const readCatalogBotSections = (): { id: string; section: string; xmlPath: string }[] => {
    const catalog = fs.readFileSync(catalogPath, 'utf8');
    const start = catalog.indexOf('const BOTS: BotConfig[] = [');
    const end = catalog.indexOf('\n];', start);
    const botDefinitions = catalog.slice(start, end);

    const objectBodies = Array.from(
        botDefinitions.matchAll(/^    \{\s*([\s\S]*?)^    \},?$/gm),
        match => match[1]
    );
    return objectBodies.flatMap(body => {
        const id = body.match(/^\s*id:\s*'([^']+)'/m)?.[1];
        const section = body.match(/^\s*section:\s*'([^']+)'/m)?.[1];
        const xmlPath = body.match(/^\s*xmlPath:\s*'([^']+)'/m)?.[1];
        return id && section && xmlPath ? [{ id, section, xmlPath }] : [];
    });
};

const readCustomBlockTypes = (): Set<string> => {
    const customBlocksPath = path.resolve(__dirname, '../../../external/bot-skeleton/scratch/blocks/Custom');
    const customSources = fs
        .readdirSync(customBlocksPath)
        .filter(fileName => fileName.endsWith('.js'))
        .map(fileName => fs.readFileSync(path.join(customBlocksPath, fileName), 'utf8'));
    const blockTypes = new Set<string>();

    customSources.forEach(source => {
        Array.from(source.matchAll(/window\.Blockly\.Blocks\.([a-zA-Z0-9_]+)\s*=/g), match =>
            blockTypes.add(match[1])
        );
        Array.from(
            source.matchAll(/register(?:OutputBlock|Output|Boolean)\(\s*\{\s*type:\s*'([a-zA-Z0-9_]+)'/g),
            match => blockTypes.add(match[1])
        );
    });

    return blockTypes;
};

describe('Free Bots template catalog', () => {
    it('references existing, well-formed Blockly XML templates with only the intentional signal alias', () => {
        const xmlPaths = readCatalogXmlPaths();
        const catalogEntries = readCatalogBotSections();
        const uniqueTemplatePaths = catalogEntries.map(entry => entry.xmlPath);
        const duplicatePaths = [...new Set(
            uniqueTemplatePaths.filter((xmlPath, index) => uniqueTemplatePaths.indexOf(xmlPath) !== index),
        )];

        expect(xmlPaths.length).toBeGreaterThan(0);
        expect(duplicatePaths).toEqual(['/bots/OverUnder_Signal_Bot.xml']);
        expect(catalogEntries.filter(entry => entry.xmlPath === '/bots/OverUnder_Signal_Bot.xml').map(entry => entry.id))
            .toEqual(expect.arrayContaining(['over-under-secret-weapon', 'over-under-signal']));

        for (const xmlPath of xmlPaths) {
            expect(xmlPath).toMatch(/^\/bots\/[^/]+\.xml$/);

            const templatePath = path.join(publicBotsPath, xmlPath.slice('/bots/'.length));
            expect(fs.existsSync(templatePath)).toBe(true);

            const xml = fs.readFileSync(templatePath, 'utf8');
            const document = new DOMParser().parseFromString(xml, 'application/xml');

            expect(document.querySelector('parsererror')).toBeNull();
            expect(document.documentElement.localName).toBe('xml');
            expect(document.querySelectorAll('block').length).toBeGreaterThan(0);
        }
    });

    it('keeps one Premium Over/Under bot on the standard stopped Builder flow', () => {
        const catalog = fs.readFileSync(catalogPath, 'utf8');
        const premiumOverUnder = catalog.match(
            /id: 'over-under-secret-weapon'[\s\S]*?\n    \},/
        )?.[0];

        expect(catalog).not.toContain("id: 'digit-pro-v1'");
        expect(catalog).not.toContain("id: 'over-under-ai-signals'");
        expect(catalog).toContain("id: 'over-under-secret-weapon'");
        expect(catalog).toContain("section: 'premium'");
        expect(catalog).toContain("value: 'Buy immediately when Run starts'");
        expect(catalog).toContain('Signal conditions come from the signal source, not this bot.');
        expect(catalog).toContain('Barrier digit');
        const botPatcher = fs.readFileSync(botPatchPath, 'utf8');
        expect(botPatcher).toContain("setField('ou_tm_init', 'NUM', 1)");
        expect(botPatcher).toContain("blockById('ou_ep_init')");
        expect(botPatcher).not.toContain("block('candle_close_entry_window'");
        expect(botPatcher).not.toContain("block('over_under_indicator_signal'");
        expect(catalog).toContain('Configure & Load');
        expect(catalog).toContain('Load stopped bot into Builder');
        expect(catalog).toContain('configureOverUnderBotXml');
        expect(premiumOverUnder).toBeDefined();
        expect(premiumOverUnder).not.toContain('signalKey');
        expect(catalog).not.toContain('EngineSelector');
        expect(catalog).not.toContain('deriv-v2-autostart');
        expect(BOT_XML_PATHS['over-under-secret-weapon']).toBe('/bots/OverUnder_Signal_Bot.xml');
        expect(catalog).not.toContain("id: 'matches-04-under-6'");
        expect(catalog).not.toContain("id: 'matches-04-under-5'");
        expect(catalog).not.toContain("id: 'matches-69-over-4'");
        expect(catalog).not.toContain("id: 'matches-69-over-5'");
        expect(fs.existsSync(path.join(publicBotsPath, 'Digit_Pro_V1.xml'))).toBe(false);
        expect(fs.existsSync(path.join(publicBotsPath, 'Over_Under_AI_Signals_Bot.xml'))).toBe(false);
        expect(BOT_XML_PATHS).not.toHaveProperty('over-under-ai-signals');
        expect(botIdFromSignal({ market: 'over_under', direction: 'OVER 5' })).toBe('over-under-signal');
        expect(botIdFromSignal({ market: 'rise_fall', direction: 'RISE' })).toBe('rise-fall-signals-v1');
        expect(BOT_XML_PATHS['over-under-signal']).toBe('/bots/OverUnder_Signal_Bot.xml');
    });

    it('keeps Blockly bot placement tied to custom blocks while retaining the Edging Bots section', () => {
        const entries = readCatalogBotSections();
        const customBlockTypes = readCustomBlockTypes();

        expect(entries).toHaveLength(readCatalogXmlPaths().length);
        expect(entries.map(entry => entry.id)).toHaveLength(new Set(entries.map(entry => entry.id)).size);

        for (const entry of entries) {
            const templatePath = path.join(publicBotsPath, entry.xmlPath.slice('/bots/'.length));
            const xml = fs.readFileSync(templatePath, 'utf8');
            const document = new DOMParser().parseFromString(xml, 'application/xml');
            const usesCustomBlock = Array.from(document.querySelectorAll('block[type], shadow[type]')).some(block =>
                customBlockTypes.has(block.getAttribute('type') || '')
            );

            if (entry.id === 'over-under-secret-weapon') {
                expect(entry.section).toBe('premium');
                expect(entry.xmlPath).toBe('/bots/OverUnder_Signal_Bot.xml');
            } else if (entry.id === 'edging-pro-engine') {
                expect(entry.section).toBe('edging');
                expect(usesCustomBlock).toBe(true);
            } else if (entry.id === 'matches-king') {
                expect(entry.section).toBe('matches-lab');
                expect(usesCustomBlock).toBe(true);
            } else {
                expect(entry.section).toBe(usesCustomBlock ? 'premium' : 'smart-contract');
            }
        }

        const catalogSource = fs.readFileSync(path.join(__dirname, '..', 'index.tsx'), 'utf8');
        expect(catalogSource).toMatch(
            /id: 'edging-pro-engine',\s*section: 'edging',[\s\S]*?xmlPath: '\/bots\/Edging_Pro_Engine\.xml'/
        );
        expect(catalogSource).toMatch(
            /id: 'matches-king',\s*section: 'matches-lab',[\s\S]*?xmlPath: '\/bots\/Matches_King\.xml'/
        );
        expect(catalogSource).toContain("title: 'Matches Lab'");
        expect(catalogSource).not.toContain('EdgingProRunnerModal');
    });

    it('ships Matches King with one per-digit stake and the requested batch controls', () => {
        const xml = fs.readFileSync(path.join(publicBotsPath, 'Matches_King.xml'), 'utf8');
        const document = new DOMParser().parseFromString(xml, 'application/xml');
        const strategy = document.querySelector('block[type="matches_king_strategy"]');
        const blockSource = fs.readFileSync(
            path.join(
                __dirname,
                '../../../external/bot-skeleton/scratch/blocks/Custom/matches_king_blocks.js'
            ),
            'utf8'
        );

        expect(document.querySelector('parsererror')).toBeNull();
        expect(document.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITMATCH');
        expect(strategy?.querySelector('field[name="DIGIT_COUNT"]')?.textContent).toBe('4');
        expect(['1', '2', '3', '4'].map(index =>
            strategy?.querySelector(`field[name="DIGIT_${index}"]`)?.textContent
        )).toEqual(['4', '5', '9', '7']);
        expect(strategy?.querySelector('field[name="STAKE"]')?.textContent).toBe('0.5');
        expect(strategy?.querySelector('field[name="MARTINGALE"]')?.textContent).toBe('2');
        expect(strategy?.querySelector('field[name="TAKE_PROFIT"]')?.textContent).toBe('10');
        expect(strategy?.querySelector('field[name="STOP_LOSS"]')?.textContent).toBe('30');
        expect(strategy?.querySelector('field[name="USE_VIRTUAL_HOOK"]')?.textContent).toBe('TRUE');
        expect(strategy?.querySelector('field[name="VIRTUAL_LOSS_THRESHOLD"]')?.textContent).toBe('2');
        expect(strategy?.querySelector('field[name="INITIAL_ENTRY_MODE"]')).toBeNull();
        expect(blockSource).not.toContain('CANDLE_CLOSE');
        expect(
            document.querySelector('statement[name="INITIALIZATION"] > block[type="matches_king_strategy"]')
        ).not.toBeNull();
        expect(
            document.querySelector(
                'statement[name="BEFOREPURCHASE_STACK"] > block[type="matches_king_purchase_condition"]'
            )
        ).not.toBeNull();
        expect(blockSource).toContain("name: 'DIGIT_COUNT'");
        expect(blockSource).toContain('`DIGIT_${digitNumber}`');
        expect(blockSource).toContain('setVisible(digitNumber <= visibleCount)');
    });

    it('ships Edging pro as an XML-configured paired-digit strategy', () => {
        const xml = fs.readFileSync(path.join(publicBotsPath, 'Edging_Pro_Engine.xml'), 'utf8');
        const document = new DOMParser().parseFromString(xml, 'application/xml');
        const strategy = document.querySelector('block[type="edging_pro_strategy"]');
        const catalogSource = fs.readFileSync(path.join(__dirname, '..', 'index.tsx'), 'utf8');

        expect(document.querySelector('parsererror')).toBeNull();
        expect(catalogSource).toContain('buy request back-to-back on a 1-tick duration');
        expect(catalogSource).toContain('they may not share an exact entry or exit tick');
        expect(document.querySelector('block[type="trade_definition_market"] field[name="SYMBOL_LIST"]')?.textContent).toBe(
            '1HZ50V'
        );
        expect(strategy).not.toBeNull();
        expect(strategy?.querySelector('field[name="LAST_X"]')?.textContent).toBe('4');
        expect(strategy?.querySelector('field[name="STAKE"]')?.textContent).toBe('0.5');
        expect(strategy?.querySelector('field[name="OVER_PREDICTION"]')?.textContent).toBe('5');
        expect(strategy?.querySelector('field[name="UNDER_PREDICTION"]')?.textContent).toBe('4');
        expect(strategy?.querySelector('field[name="USE_VIRTUAL_HOOK"]')?.textContent).toBe('TRUE');
        expect(document.querySelectorAll('block[type="trade_definition"], block[type="before_purchase"], block[type="after_purchase"]')).toHaveLength(
            3
        );
    });

    it('attaches Edging pro settings to Run once and its entry rule to Purchase conditions', () => {
        const xml = fs.readFileSync(path.join(publicBotsPath, 'Edging_Pro_Engine.xml'), 'utf8');
        const document = new DOMParser().parseFromString(xml, 'application/xml');

        expect(
            document.querySelector('statement[name="INITIALIZATION"] > block[type="edging_pro_strategy"]')
        ).not.toBeNull();
        expect(
            document.querySelector('statement[name="BEFOREPURCHASE_STACK"] > block[type="edging_pro_purchase_condition"]')
        ).not.toBeNull();
        expect(document.querySelectorAll('block[type="edging_pro_strategy"]')).toHaveLength(1);
        expect(document.querySelectorAll('block[type="edging_pro_purchase_condition"]')).toHaveLength(1);
    });

    it('keeps Even Odd Strike Eagle limited to its Even/Odd strategy', () => {
        const xml = fs.readFileSync(path.join(publicBotsPath, 'Even_Odd_Strike_Eagle.xml'), 'utf8');
        const document = new DOMParser().parseFromString(xml, 'application/xml');
        const purchaseTypes = Array.from(document.querySelectorAll('block[type="apollo_purchase2"]')).map(
            block => block.querySelector('field[name="PURCHASE_LIST"]')?.textContent?.trim()
        );

        expect(document.querySelectorAll('block[type="variables_is_option"], block[type="variables_set_option"]')).toHaveLength(
            0
        );
        expect(purchaseTypes).toEqual(['DIGITEVEN', 'DIGITODD']);
        expect(document.querySelector('block[type="before_purchase"]')?.getAttribute('collapsed')).not.toBe('true');
        expect(document.querySelector('block[type="after_purchase"]')?.getAttribute('collapsed')).not.toBe('true');
        expect(xml).not.toMatch(/DIGITOVER|DIGITUNDER|RISE|FALL|apex|multi.?strategy/i);
    });

    it('registers Even Odd Beast in Premium Bots with both parity gates and risk controls', () => {
        const xml = fs.readFileSync(path.join(publicBotsPath, 'Even_Odd_Beast.xml'), 'utf8');
        const document = new DOMParser().parseFromString(xml, 'application/xml');
        const catalog = fs.readFileSync(catalogPath, 'utf8');
        const purchaseTypes = Array.from(document.querySelectorAll('block[type="apollo_purchase2"]')).map(
            block => block.querySelector('field[name="PURCHASE_LIST"]')?.textContent?.trim()
        );
        const signalSides = Array.from(document.querySelectorAll('block[type="even_odd_beast_signal"]')).map(
            block => block.querySelector('field[name="SIDE"]')?.textContent?.trim()
        );
        const signalModes = Array.from(document.querySelectorAll('block[type="even_odd_beast_signal"]')).map(
            block => block.querySelector('field[name="MODE"]')?.textContent?.trim()
        );

        expect(document.querySelector('parsererror')).toBeNull();
        expect(purchaseTypes).toEqual(['DIGITEVEN', 'DIGITODD']);
        expect(signalSides).toEqual(['EVEN', 'ODD']);
        expect(signalModes).toEqual(['AUTO', 'AUTO']);
        expect(document.querySelector('field[name="SYMBOL_LIST"]')?.textContent).toBe('1HZ25V');
        expect(document.querySelector('field[name="CANDLEINTERVAL_LIST"]')?.textContent).toBe('60');
        expect(document.querySelector('field[name="DURATIONTYPE_LIST"]')?.textContent).toBe('t');
        expect(
            document.querySelector(
                'block[id="eob_set_stake"] value[name="VALUE"] block[type="math_number"] field[name="NUM"]'
            )?.textContent
        ).toBe('0.7');
        expect(document.querySelector('block[id="eob_set_martingale"] field[name="NUM"]')?.textContent).toBe('2');
        expect(document.querySelector('block[id="eob_set_take_profit"] field[name="NUM"]')?.textContent).toBe('10');
        expect(document.querySelector('block[id="eob_set_stop_loss"] field[name="NUM"]')?.textContent).toBe('50');
        expect(document.querySelector('block[id="eob_set_max_trades"] field[name="NUM"]')?.textContent).toBe('50');
        expect(document.querySelector('block[id="eob_set_completed_trades"] field[name="NUM"]')?.textContent).toBe('0');
        expect(document.querySelector(
            'block[type="after_purchase"] statement[name="AFTERPURCHASE_STACK"] > ' +
            'block[id="eob_increment_completed_trades"] > next > block[id="eob_martingale_after_settlement"]'
        )).not.toBeNull();
        expect(document.querySelector('block[id="eob_trade_limit_reached"]')).not.toBeNull();
        expect(document.querySelector('block[id="eob_trade_limit_message"]')).not.toBeNull();
        expect(document.querySelector('statement[name="ELSE"] block[type="trade_again"]')).not.toBeNull();
        expect(catalog).toContain("id: 'even-odd-beast',\n        section: 'premium'");
        expect(catalog).toContain("name: 'Even Odd Beast'");
        expect(catalog).toContain('without requiring another digit match');
        expect(catalog).toContain("value: 'Repeat selected side while setup holds'");
        expect(catalog).not.toContain('one trade per qualifying 1-minute candle');
        expect(getSmartOver2JournalScope('even-odd-beast')).toBe('even-odd-beast');
    });

    it('uses separate Run once thresholds for virtual losses and live wins before switching sides', () => {
        const xml = fs.readFileSync(path.join(publicBotsPath, 'Even_Odd_Strike_Eagle.xml'), 'utf8');
        const document = new DOMParser().parseFromString(xml, 'application/xml');
        const settings = document.querySelector('block[type="even_odd_strike_eagle_virtual_hook_settings"]');
        const settingsVariable = settings?.querySelector(
            'value[name="LOSS_THRESHOLD"] block[type="variables_get"] field[name="VAR"]'
        );
        const vhLossStartValue = document.querySelector(
            'block[id="eose_set_vh_losses"] value[name="VALUE"] block[type="math_number"] field[name="NUM"]'
        );
        const switchAfterStartValue = document.querySelector(
            'block[id="eose_set_switch_after"] value[name="VALUE"] block[type="math_number"] field[name="NUM"]'
        );
        const gate = document.querySelector(
            'block[type="before_purchase"] > statement[name="BEFOREPURCHASE_STACK"] > ' +
                'block[type="controls_if"] > value[name="IF0"] > ' +
                'block[type="even_odd_strike_eagle_virtual_hook_gate"]'
        );
        const activeSide = gate?.querySelector('value[name="SIDE"] block[type="variables_get"] field[name="VAR"]');
        const countWins = document.querySelector('block[id="eose_count_winning_trade"]');
        const countWinsResult = countWins?.querySelector(
            'value[name="IF0"] block[type="contract_check_result"] field[name="CHECK_RESULT"]'
        );
        const winOnlyCounter = countWins?.querySelector(
            'statement[name="DO0"] > block[id="eose_increment_count"]'
        );
        const switchAfterWins = countWins?.querySelector('block[id="eose_switch_side_after_threshold"]');
        const realTradeSwitchComparison = document.querySelector(
            'block[id="eose_count_reaches_threshold"]'
        );
        const tradeCountVariable = realTradeSwitchComparison?.querySelector(
            'value[name="A"] block[type="variables_get"] field[name="VAR"]'
        );
        const switchAfterVariable = realTradeSwitchComparison?.querySelector(
            'value[name="B"] block[type="variables_get"] field[name="VAR"]'
        );

        expect(vhLossStartValue?.textContent).toBe('3');
        expect(switchAfterStartValue?.textContent).toBe('3');
        expect(settingsVariable?.textContent).toBe('Consecutive VH Losses');
        expect(activeSide?.textContent).toBe('Active Side');
        expect(gate).not.toBeNull();
        expect(countWinsResult?.textContent).toBe('win');
        expect(winOnlyCounter).not.toBeNull();
        expect(switchAfterWins).not.toBeNull();
        expect(tradeCountVariable?.textContent).toBe('Side Trade Count');
        expect(switchAfterVariable?.textContent).toBe('Switch After');
        expect(Array.from(document.querySelectorAll('variable')).map(variable => variable.textContent)).not.toContain(
            'Virtual Losses / Wins'
        );
    });

    it('keeps the Rise/Fall-specific journal signature only in its own Free Bot', () => {
        const templatesWithRiseFallJournal = readCatalogXmlPaths().filter(xmlPath => {
            const templatePath = path.join(publicBotsPath, xmlPath.slice('/bots/'.length));
            const xml = fs.readFileSync(templatePath, 'utf8');
            return xml.includes('bp_direct_journal') || xml.includes('INDICATORS | ADX:');
        });

        expect(templatesWithRiseFallJournal).toEqual(['/bots/Rise_Fall_Master_Bot.xml']);
    });

    it('keeps shared Smart Over 2 analysis in its two bots and hides it elsewhere', () => {
        const riseFallRow = {
            message: 'INDICATORS | ADX: 24 | RSI: 51 | MACD Histogram: 0.4',
            extra: { botTemplateId: 'rise-fall-master' },
        };
        const legacySmartOver2Row = {
            message: 'Smart Over 2 · Market: R_25 · Last 4: [3, 4, 5, 6]',
            extra: {},
        };
        const previouslyMisattributedSmartOver2Row = {
            message: 'Smart Over 2 · Market: R_25 · Last 4: [3, 4, 5, 6]',
            extra: { botTemplateId: 'rise-fall-master' },
        };
        const legacyVolatilityScanRow = {
            message: '[Volatility Scan] Entry order submitted · 1HZ25V · DIGITOVER',
            extra: {},
        };
        const otherBotRow = { message: 'Other bot journal entry', extra: { botTemplateId: 'matches-signal' } };

        expect(shouldShowJournalEntryForBot(riseFallRow, 'rise-fall-master')).toBe(true);
        expect(shouldShowJournalEntryForBot(riseFallRow, 'rise-fall-signals-v1')).toBe(true);
        expect(shouldShowJournalEntryForBot(riseFallRow, 'matches-signal')).toBe(false);
        expect(shouldShowJournalEntryForBot(legacySmartOver2Row, 'rise-fall-master')).toBe(true);
        expect(shouldShowJournalEntryForBot(legacySmartOver2Row, 'smart-over-2')).toBe(true);
        expect(shouldShowJournalEntryForBot(legacySmartOver2Row, 'smart-over-2-v2')).toBe(true);
        expect(shouldShowJournalEntryForBot(legacySmartOver2Row, 'smart-over-2-v3')).toBe(true);
        expect(getSmartOver2RecoveryContractType('smart-over-2')).toBe('DIGITUNDER');
        expect(getSmartOver2RecoveryContractType('smart-over-2-v2')).toBe('DIGITOVER');
        expect(getSmartOver2RecoveryContractType('smart-over-2-v3')).toBe('DIGITOVER');
        expect(shouldShowJournalEntryForBot(previouslyMisattributedSmartOver2Row, 'smart-over-2')).toBe(true);
        expect(shouldShowJournalEntryForBot(legacySmartOver2Row, 'matches-signal')).toBe(false);
        expect(shouldShowJournalEntryForBot(legacyVolatilityScanRow, 'smart-over-2')).toBe(false);
        expect(shouldShowJournalEntryForBot(otherBotRow, 'matches-signal')).toBe(true);
    });

    it('uses the recovery-aware purchase block while keeping Over 2 as the normal entry', () => {
        const xml = fs.readFileSync(path.join(publicBotsPath, 'Smart_Over_2_Bot.xml'), 'utf8');
        const document = new DOMParser().parseFromString(xml, 'application/xml');

        expect(document.querySelector('block[type="smart_over2_recovery_gate"]')).not.toBeNull();
        expect(document.querySelector('block[type="smart_over2_recovery_gate"] value[name="COUNT"]')).toBeNull();
        expect(
            document.querySelector(
                'block[type="smart_over2_recovery_gate"] value[name="MARTINGALE"] shadow[type="math_number"] field[name="NUM"]'
            )?.textContent
        ).toBe('1.2');
        expect(document.querySelector('block[type="smart_over2_recovery_purchase"]')).not.toBeNull();
        expect(document.querySelector('block[type="apollo_purchase2"]')).toBeNull();
        expect(
            document.querySelector(
                'block[type="trade_definition_tradeoptions"] value[name="PREDICTION"] shadow[type="math_number_positive"] field[name="NUM"]'
            )?.textContent
        ).toBe('2');
        expect(
            document.querySelector(
                'block[type="trade_definition_tradeoptions"] value[name="AMOUNT"] block[type="variables_get"] field[name="VAR"]'
            )?.textContent
        ).toBe('Stake');
        expect(
            document.querySelector(
                'block[type="trade_definition_tradeoptions"] value[name="PREDICTION"] block[type="variables_get"] field[name="VAR"]'
            )?.textContent
        ).toBe('Over Prediction');
        expect(document.querySelector('block[type="trade_definition"] statement[name="INITIALIZATION"]')).not.toBeNull();
        expect(document.querySelector('block[type="variables_set"] field[name="VAR"]')?.textContent).toBe('Stake');
        expect(document.querySelector('block[type="smart_over2_recovery_settings"]')).not.toBeNull();
        expect(
            document.querySelector(
                'block[type="trade_definition"] statement[name="INITIALIZATION"] block[type="smart_over2_recovery_settings"]'
            )
        ).not.toBeNull();
        expect(
            document.querySelector('block[type="smart_over2_recovery_settings"] field[name="ENTRY_DIGIT_COUNT"]')
                ?.textContent
        ).toBe('4');
        expect(
            document.querySelector('block[type="smart_over2_recovery_settings"] field[name="USE_VIRTUAL_HOOK"]')
                ?.textContent
        ).toBe('TRUE');
        expect(
            document.querySelector('block[type="smart_over2_recovery_settings"] field[name="MAX_VIRTUAL_LOSSES"]')
                ?.textContent
        ).toBe('2');
        expect(
            document.querySelector(
                'block[type="smart_over2_recovery_settings"] field[name="RECOVERY_CONTRACT_TYPE"]'
            )?.textContent
        ).toBe('DIGITUNDER');
        const gateVariableNames = Array.from(
            document.querySelectorAll('block[type="smart_over2_recovery_gate"] field[name="VAR"]')
        ).map(field => field.textContent);
        [
            'Martingale factor',
            'Target Profit',
            'Stop Loss',
            'Use Martingale',
            'Over Prediction',
            'Under Prediction',
        ].forEach(variableName => expect(gateVariableNames).toContain(variableName));
        expect(gateVariableNames).not.toContain('Maximum Virtual Hook losses');
        expect(gateVariableNames).not.toContain('Use Virtual Hook');
        expect(document.querySelector('block[type="smart_over2_recovery_gate"] value[name="USE_VIRTUAL_HOOK"]')).toBeNull();
        expect(document.querySelector('block[type="smart_over2_recovery_gate"] value[name="MAX_VIRTUAL_LOSSES"]')).toBeNull();
    });

    it('includes separate V1, V2, and V3 templates in the Premium Bots catalog', () => {
        const templatesWithGate = readCatalogXmlPaths().filter(xmlPath => {
            const templatePath = path.join(publicBotsPath, xmlPath.slice('/bots/'.length));
            const xml = fs.readFileSync(templatePath, 'utf8');
            return (
                xml.includes('type="smart_over2_entry_gate"') ||
                xml.includes('type="smart_over2_recovery_gate"') ||
                xml.includes('type="smart_over2_v3_entry_gate"')
            );
        });

        expect(templatesWithGate).toEqual([
            '/bots/Smart_Over_2_Bot.xml',
            '/bots/Smart_Over_2_Bot_V2.xml',
            '/bots/Smart_Over_2_Bot_V3.xml',
        ]);

        const catalog = fs.readFileSync(catalogPath, 'utf8');
        expect(catalog).toContain("name: 'Smart Over 2 Bot V1'");
        expect(catalog).toContain("name: 'Smart Over 2 Bot V2'");
        expect(catalog).toContain("name: 'Smart Over 2 Bot V3'");
        expect(catalog).toContain("id: 'smart-over-2-v2',\n        section: 'premium'");
        expect(catalog).toContain("id: 'smart-over-2-v3',\n        section: 'premium'");

        const v2Xml = fs.readFileSync(path.join(publicBotsPath, 'Smart_Over_2_Bot_V2.xml'), 'utf8');
        const v2Document = new DOMParser().parseFromString(v2Xml, 'application/xml');
        expect(v2Document.querySelector('parsererror')).toBeNull();
        expect(v2Document.querySelector('block[type="smart_over2_recovery_settings"]')).not.toBeNull();
        expect(
            v2Document.querySelector(
                'block[type="trade_definition"] statement[name="INITIALIZATION"] block[type="smart_over2_recovery_settings"]'
            )
        ).not.toBeNull();
        expect(
            v2Document.querySelector(
                'block[type="smart_over2_recovery_settings"] field[name="USE_VIRTUAL_HOOK"]'
            )?.textContent
        ).toBe('TRUE');
        expect(
            v2Document.querySelector(
                'block[type="smart_over2_recovery_settings"] field[name="MAX_VIRTUAL_LOSSES"]'
            )?.textContent
        ).toBe('2');
        expect(
            v2Document.querySelector(
                'block[type="smart_over2_recovery_settings"] field[name="RECOVERY_CONTRACT_TYPE"]'
            )?.textContent
        ).toBe('DIGITOVER');
        expect(
            v2Document.querySelector(
                'block[type="smart_over2_recovery_settings"] field[name="ENTRY_DIGIT_COUNT"]'
            )?.textContent
        ).toBe('4');
        expect(v2Document.querySelector('block[type="smart_over2_recovery_gate"] value[name="COUNT"]')).toBeNull();
        expect(
            v2Document.querySelector(
                'block[type="trade_definition_tradeoptions"] value[name="PREDICTION"] block[type="variables_get"] field[name="VAR"]'
            )?.textContent
        ).toBe('Over Prediction');
        expect(v2Document.querySelector('variable[id="smart_over2_var_over_prediction"]')?.textContent).toBe(
            'Over Prediction'
        );
        expect(v2Document.querySelector('variable[id="smart_over2_var_recovery_prediction"]')?.textContent).toBe(
            'Recovery Prediction'
        );
        expect(
            v2Document.querySelector(
                'block[type="smart_over2_recovery_gate"] value[name="RECOVERY_PREDICTION"] block[type="variables_get"] field[name="VAR"]'
            )?.textContent
        ).toBe('Recovery Prediction');

        const v3Xml = fs.readFileSync(path.join(publicBotsPath, 'Smart_Over_2_Bot_V3.xml'), 'utf8');
        const v3Document = new DOMParser().parseFromString(v3Xml, 'application/xml');
        expect(v3Document.querySelector('parsererror')).toBeNull();
        expect(
            v3Document.querySelector(
                'block[type="trade_definition"] statement[name="INITIALIZATION"] block[type="smart_over2_v3_settings"]'
            )
        ).not.toBeNull();
        expect(v3Document.querySelector('block[type="smart_over2_v3_entry_gate"]')).not.toBeNull();
        expect(v3Document.querySelector('block[type="smart_over2_v3_purchase"]')).not.toBeNull();
        expect(v3Document.querySelector('block[type="smart_over2_v3_settlement"]')).not.toBeNull();
        expect(v3Document.querySelector('variable[id*="recovery"]')).toBeNull();
        expect(v3Document.querySelector('[type*="recovery"]')).toBeNull();
        expect(v3Xml).not.toContain('Under Prediction');
        expect(
            v3Document.querySelector(
                'block[type="trade_definition_tradeoptions"] value[name="PREDICTION"] block[type="variables_get"] field[name="VAR"]'
            )?.textContent
        ).toBe('Over Prediction');
        expect(
            v3Document.querySelector('block[type="smart_over2_v3_settings"] field[name="OVER_PREDICTION"]')
                ?.textContent
        ).toBe('2');
        expect(
            v3Document.querySelector('block[type="smart_over2_v3_settings"] field[name="ENTRY_DIGIT_COUNT"]')
                ?.textContent
        ).toBe('4');
        expect(
            v3Document.querySelector('block[type="smart_over2_v3_settings"] field[name="USE_VIRTUAL_HOOK"]')
                ?.textContent
        ).toBe('TRUE');
        expect(
            v3Document.querySelector('block[type="smart_over2_v3_settings"] field[name="MAX_VIRTUAL_LOSSES"]')
                ?.textContent
        ).toBe('2');
    });

    it('recognizes a V2 built-in template filename when choosing the recovery direction', () => {
        expect(getSmartOver2RecoveryContractType('Smart_Over_2_Bot_V2.xml')).toBe('DIGITOVER');
    });
});
