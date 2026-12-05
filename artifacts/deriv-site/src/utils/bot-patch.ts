// ─── Shared bot XML patching utilities ────────────────────────────────────────
// Used by both Free Bots and Signal Engine pages so both always load and patch
// the same real XML files.

import {
    scheduleWorkspaceReveal,
} from '@/external/bot-skeleton/scratch/utils';
import { getContractTypeOptions } from '@/external/bot-skeleton/scratch/shared';
import ApiHelpers from '@/external/bot-skeleton/services/api/api-helpers';
import {
    DURATIONS,
    TRADE_TYPE_CATEGORIES,
    TRADE_TYPES,
} from '@/components/shared/utils/common-data';
import { applyCandleCloseEntryGate } from './candle-close-entry';
import {
    acquireBlocklyXmlImportGuard,
    BLOCKLY_XML_IMPORT_SETTLE_MS,
} from '@/external/bot-skeleton/utils/blockly-xml-import-guard';
import {
    getOverUnderIndicatorModeConfig,
    OVER_UNDER_INDICATOR_MODES,
    type OverUnderIndicatorMode,
} from './over-under-indicator-strategy';
import { DERIV_CONTINUOUS_VOLATILITIES, DERIV_VOLATILITIES } from './deriv-volatilities';

export interface BotSignal {
    symbol:           string;
    symbolLabel:      string;
    direction:        string;   // e.g. "MATCHES 4", "DIFFERS 9", "EVEN", "ODD"
    entryPoint:       string;   // e.g. "Digit 4", "Digit 0"
    confidence:       number;
    market:           string;   // 'matches_differs' | 'even_odd' | 'over_under' | 'rise_fall'
    savedAt?:         number;
    expiresAt?:       number;
    recoveryBarrier?:      number;   // Over/Under: AI-picked fallback barrier after a loss
    contractType?:         string;   // e.g. "DIGITOVER", "DIGITUNDER" — for Elite bot (primary)
    recoveryContractType?: string;   // OPPOSITE contract type for recovery (e.g. DIGITUNDER when primary is DIGITOVER)
    indicatorMode?:         OverUnderIndicatorMode;
    sourceSide?:            'OVER' | 'UNDER';
    maxTrades?:             number;
    evenOddStrategy?:       '1' | '2' | '4';
}

export interface OverUnderBotSettings {
    mode: OverUnderIndicatorMode;
    side?: 'OVER' | 'UNDER';
    barrier?: number;
    stake: number;
    takeProfit: number;
    stopLoss: number;
    martingale: number;
    maxTrades?: number;
}

export interface MatchesKingBotSettings {
    stake: number;
    takeProfit: number;
    stopLoss: number;
    martingale: number;
    digits: number[];
    useVirtualHook: boolean;
    virtualLossThreshold: number;
}

export interface BlockPatch {
    blockId:    string;
    numValue?:  number;   // patches math_number → field[NUM]
    textValue?: string;   // patches text        → field[TEXT]
}

// ─── Bot ID → XML path mapping ────────────────────────────────────────────────

export const BOT_XML_PATHS: Record<string, string> = {
    'matches-king':              '/bots/Matches_King.xml',
    'matches-signal':           '/bots/Matches_Signal_Bot.xml',
    'differ-v2':                '/bots/BINARYTOOL@_DIFFER_V2.0_(1)_(1)_1765711647662.xml',
    'even-odd-scanner':         '/bots/BINARYTOOL@EVEN_ODD_THUNDER_AI_PRO_BOT_1765711647662.xml',
    'even-odd-recovery':        '/bots/EVEN_ODD_RECOVERY_BOT.xml',
    'over-under-signal':        '/bots/OverUnder_Signal_Bot.xml',
    'over-under-secret-weapon': '/bots/OverUnder_Signal_Bot.xml',
    'elite-entry-scanner':      '/bots/Elite_Entry_Scanner_Bot.xml',
    'over-destroyer':           '/bots/Over_Destroyer_Bot.xml',
    'under-destroyer':          '/bots/Under_Destroyer_Bot.xml',
    'even-odd-beast':           '/bots/Even_Odd_Beast.xml',
    // Reuse the established risk-control skeleton, then convert its entry and
    // contract blocks in configureRiseFallSignalsBotXml before importing it.
    'rise-fall-signals-v1':     '/bots/Even_Odd_Beast.xml',
};

// Resolve which Destroyer bot to use from an OVER/UNDER direction string
// (e.g. "OVER 1", "UNDER 6"). Used by the AI Signal Orb's "Save and Run" flow.
export function destroyerBotIdFromDirection(direction: string): string {
    return direction.trim().toUpperCase().startsWith('UNDER') ? 'under-destroyer' : 'over-destroyer';
}

// Resolve which bot to use from a signal's market + direction
export function botIdFromSignal(signal: Pick<BotSignal, 'market' | 'direction'>): string {
    // Route Over/Under signals through the remaining public signal template.
    if (signal.market === 'over_under')      return 'over-under-signal';
    if (signal.market === 'rise_fall')       return 'rise-fall-signals-v1';
    if (signal.market === 'matches_differs') {
        return signal.direction.toUpperCase().startsWith('DIFFERS')
            ? 'differ-v2'
            : 'matches-signal';
    }
    return 'even-odd-scanner';
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function parseDigitFrom(str: string): number {
    const m = str.match(/\d+/);
    return m ? parseInt(m[0], 10) : 0;
}

// ─── DOM patcher ──────────────────────────────────────────────────────────────
// Walks the bot XML by block ID and updates math_number/text values in-place.

export function patchBotXml(
    xmlText:               string,
    symbol:                string,
    patches:               BlockPatch[],
    duration?:             number,
    contractType?:         string,
    recoveryContractType?: string,
    symbolLabel?:          string,
): Document {
    const doc = new DOMParser().parseFromString(xmlText, 'text/xml');

    // 0. Patch TYPE_LIST (DIGITOVER / DIGITUNDER / DIGITEVEN / DIGITODD)
    if (contractType) {
        const allFieldsCt = doc.getElementsByTagName('field');
        for (let i = 0; i < allFieldsCt.length; i++) {
            if (allFieldsCt[i].getAttribute('name') === 'TYPE_LIST') {
                allFieldsCt[i].textContent = contractType;
                break;
            }
        }
    }

    // 0b. Patch PURCHASE_LIST blocks for cross-direction recovery.
    //     Primary purchase path   → contractType
    //     Recovery purchase paths → recoveryContractType
    //     Block IDs sourced from: Elite_Entry_Scanner_Bot.xml and both Destroyer bots
    //     (Over_Destroyer_Bot.xml / Under_Destroyer_Bot.xml).
    //     Destroyer bots share the same primary/recovery purchase block IDs.
    if (contractType || recoveryContractType) {
        const primaryIds  = new Set([':Nx^]Pu__xj[_w$h8*VZ', '4y{oJ}JR+rPE+*k/d7zV']);
        const recoveryIds = new Set(['zOCam5W}Z-j~)}t9XOPF', 'BvzdHe]!O+GD=E;c7NS6', 'JTxBKT[gw:s;+QK9bw,!']);
        const allPurchaseBlocks = doc.getElementsByTagName('block');
        for (let i = 0; i < allPurchaseBlocks.length; i++) {
            const bid = allPurchaseBlocks[i].getAttribute('id') ?? '';
            let targetType: string | undefined;
            if (primaryIds.has(bid)  && contractType)         targetType = contractType;
            if (recoveryIds.has(bid) && recoveryContractType) targetType = recoveryContractType;
            if (!targetType) continue;
            const pFields = allPurchaseBlocks[i].getElementsByTagName('field');
            for (let j = 0; j < pFields.length; j++) {
                if (pFields[j].getAttribute('name') === 'PURCHASE_LIST') {
                    pFields[j].textContent = targetType;
                }
            }
        }
    }

    // 1. Patch SYMBOL_LIST (first match = market block)
    const allFields = doc.getElementsByTagName('field');
    for (let i = 0; i < allFields.length; i++) {
        if (allFields[i].getAttribute('name') === 'SYMBOL_LIST') {
            allFields[i].textContent = symbol;
            break;
        }
    }

    // 1b. Patch DURATION values across the whole bot.
    //
    // Strategy: for every <value name="DURATION"> we do THREE things so the
    // correct tick count wins regardless of Blockly shadow/block precedence:
    //
    //   a) Patch the NUM field of any existing <shadow> or <block> child
    //      (keeps backward-compat; also patches the existing shadow in-place).
    //   b) INSERT a new explicit <block type="math_number"> as a child of the
    //      value element.  In Blockly XML, a <block> always takes precedence
    //      over a <shadow>, so this is the definitive override. Mobile Chrome
    //      DOMParser quirks cannot affect a freshly-created element.
    //   c) Also patch any variables_set block whose VAR is "duration"
    //      (case-insensitive) in case the bot uses a dedicated variable.
    //
    // NOTE: querySelectorAll() is unreliable on XML documents (DOMParser
    // 'text/xml') in mobile Chrome — it silently returns empty NodeLists.
    // We use explicit getElementsByTagName() + createElement() instead.
    if (typeof duration === 'number' && duration >= 1) {
        const ticks    = Math.max(1, Math.min(10, Math.round(duration)));
        const numTypes = new Set(['math_number', 'math_number_positive']);
        const allValues = doc.getElementsByTagName('value');

        for (let i = 0; i < allValues.length; i++) {
            if (allValues[i].getAttribute('name') !== 'DURATION') continue;
            const valueEl = allValues[i];

            // a) Patch NUM field in existing shadow/block children
            const tagNames = ['shadow', 'block'] as const;
            for (const tag of tagNames) {
                const hosts = valueEl.getElementsByTagName(tag);
                for (let j = 0; j < hosts.length; j++) {
                    const host = hosts[j];
                    if (!numTypes.has(host.getAttribute('type') ?? '')) continue;
                    const numFields = host.getElementsByTagName('field');
                    for (let k = 0; k < numFields.length; k++) {
                        if (numFields[k].getAttribute('name') === 'NUM') {
                            numFields[k].textContent = String(ticks);
                        }
                    }
                }
            }

            // b) Insert an explicit <block type="math_number"> as a direct child
            //    of <value name="DURATION">. In Blockly XML a <block> always
            //    takes precedence over a <shadow>, so this is the definitive
            //    override that ensures the correct tick count is used no matter
            //    what the shadow says or how the runtime reads it.
            //    Remove any pre-existing explicit blocks first to avoid doubles.
            const existingBlocks = valueEl.getElementsByTagName('block');
            for (let j = existingBlocks.length - 1; j >= 0; j--) {
                existingBlocks[j].parentNode?.removeChild(existingBlocks[j]);
            }
            const overrideBlock = doc.createElement('block');
            overrideBlock.setAttribute('type', 'math_number');
            const overrideField = doc.createElement('field');
            overrideField.setAttribute('name', 'NUM');
            overrideField.textContent = String(ticks);
            overrideBlock.appendChild(overrideField);
            valueEl.appendChild(overrideBlock);

        }

        // Also patch any variables_set block whose VAR is named "duration"
        //    (case-insensitive). Some bot XMLs initialise a duration variable
        //    separately from the DURATION value slot.
        const allBlocks2 = doc.getElementsByTagName('block');
        for (let i = 0; i < allBlocks2.length; i++) {
            if (allBlocks2[i].getAttribute('type') !== 'variables_set') continue;
            const vfields = allBlocks2[i].getElementsByTagName('field');
            let isDur = false;
            for (let f = 0; f < vfields.length; f++) {
                if (vfields[f].getAttribute('name') !== 'VAR') continue;
                if ((vfields[f].textContent ?? '').trim().toLowerCase() === 'duration') {
                    isDur = true; break;
                }
            }
            if (!isDur) continue;
            const inner = allBlocks2[i].getElementsByTagName('block');
            for (let b = 0; b < inner.length; b++) {
                if (!numTypes.has(inner[b].getAttribute('type') ?? '')) continue;
                const nf = inner[b].getElementsByTagName('field');
                for (let k = 0; k < nf.length; k++) {
                    if (nf[k].getAttribute('name') === 'NUM') {
                        nf[k].textContent = String(ticks);
                    }
                }
                break;
            }
        }
    }

    // 2. Patch initialisation blocks by variables_set block ID
    const allBlocks = doc.getElementsByTagName('block');
    for (let i = 0; i < allBlocks.length; i++) {
        const block = allBlocks[i];
        const bid   = block.getAttribute('id') ?? '';
        const patch = patches.find(p => p.blockId === bid);
        if (!patch) continue;

        const children = block.childNodes;
        for (let j = 0; j < children.length; j++) {
            const node = children[j] as Element;
            if (node.nodeType !== 1) continue;
            if (node.getAttribute('name') !== 'VALUE') continue;

            const innerBlocks = node.getElementsByTagName('block');
            for (let k = 0; k < innerBlocks.length; k++) {
                const btype = innerBlocks[k].getAttribute('type');

                if (btype === 'math_number' && patch.numValue !== undefined) {
                    const numFields = innerBlocks[k].getElementsByTagName('field');
                    for (let m = 0; m < numFields.length; m++) {
                        if (numFields[m].getAttribute('name') === 'NUM') {
                            numFields[m].textContent = String(patch.numValue);
                        }
                    }
                    break;
                }

                if (btype === 'text' && patch.textValue !== undefined) {
                    const txtFields = innerBlocks[k].getElementsByTagName('field');
                    for (let m = 0; m < txtFields.length; m++) {
                        if (txtFields[m].getAttribute('name') === 'TEXT') {
                            txtFields[m].textContent = patch.textValue;
                        }
                    }
                    break;
                }
            }
            break;
        }
    }

    // 2b. Patch shadow elements by ID.
    // Some bots (e.g. even-odd-scanner) encode adjustable values like martingale
    // multiplier in <shadow> elements rather than <block> elements. The step-2
    // block walker skips shadows, so we do a dedicated shadow pass here.
    const allShadows = doc.getElementsByTagName('shadow');
    for (let i = 0; i < allShadows.length; i++) {
        const shadow = allShadows[i];
        const sid    = shadow.getAttribute('id') ?? '';
        const patch  = patches.find(p => p.blockId === sid);
        if (!patch) continue;
        const sFields = shadow.getElementsByTagName('field');
        for (let j = 0; j < sFields.length; j++) {
            if (patch.numValue  !== undefined && sFields[j].getAttribute('name') === 'NUM')
                sFields[j].textContent = String(patch.numValue);
            if (patch.textValue !== undefined && sFields[j].getAttribute('name') === 'TEXT')
                sFields[j].textContent = patch.textValue;
        }
    }

    // 3. Replace hardcoded market names in notify shadow TEXT fields.
    //
    // Some bots (e.g. even-odd-scanner) have notify messages like
    // "Contract bought: Volatility 100 Index — EVEN" baked into <shadow> elements.
    // <shadow> elements can't be targeted by block-id patches, so we scan every
    // TEXT field inside a <shadow> and replace any known default with the real label.
    if (symbolLabel) {
        const knownDefaults = ['Volatility 100 Index', 'Volatility 25 Index', 'Volatility 10 Index',
                               'Volatility 50 Index', 'Volatility 75 Index', 'Volatility 10 (1s) Index',
                               'Volatility 25 (1s) Index', 'Volatility 50 (1s) Index',
                               'Volatility 100 (1s) Index', 'Volatility 75 (1s) Index'];
        const shadowEls = doc.getElementsByTagName('shadow');
        for (let i = 0; i < shadowEls.length; i++) {
            if (shadowEls[i].getAttribute('type') !== 'text') continue;
            const fields = shadowEls[i].getElementsByTagName('field');
            for (let f = 0; f < fields.length; f++) {
                if (fields[f].getAttribute('name') !== 'TEXT') continue;
                const cur = fields[f].textContent ?? '';
                for (const def of knownDefaults) {
                    if (cur.includes(def)) {
                        fields[f].textContent = cur.replace(def, symbolLabel);
                        break;
                    }
                }
            }
        }
    }

    return doc;
}

export function configureEvenOddBeastBotXml(
    doc: Document,
    side: string,
    maxTrades = 50,
    entryMode: 'LOCKED' | 'STRATEGY_2' | 'STRATEGY_4' = 'LOCKED',
): Document {
    const selectedSide = String(side ?? '').trim().toUpperCase();
    if (selectedSide !== 'EVEN' && selectedSide !== 'ODD') {
        throw new Error('Even Odd Beast needs an EVEN or ODD signal side.');
    }
    if (!Number.isInteger(maxTrades) || maxTrades < 1 || maxTrades > 10000) {
        throw new Error('Maximum trades must be a whole number from 1 to 10,000.');
    }
    if (entryMode !== 'LOCKED' && entryMode !== 'STRATEGY_2' && entryMode !== 'STRATEGY_4') {
        throw new Error('Even Odd Beast entry mode is not supported.');
    }

    const blocks = Array.from(doc.getElementsByTagName('block'));
    const blockById = (id: string): Element => {
        const block = blocks.find(candidate => candidate.getAttribute('id') === id);
        if (!block) throw new Error(`Even Odd Beast XML is missing the ${id} block.`);
        return block;
    };
    const setField = (blockId: string, fieldName: string, value: string) => {
        const block = blockById(blockId);
        const field = Array.from(block.getElementsByTagName('field'))
            .find(candidate => candidate.getAttribute('name') === fieldName);
        if (!field) throw new Error(`Even Odd Beast XML is missing ${fieldName} on ${blockId}.`);
        field.textContent = value;
    };

    setField('eob_even_signal', 'SIDE', selectedSide);
    setField('eob_even_signal', 'MODE', entryMode);
    setField('eob_purchase_even', 'PURCHASE_LIST', selectedSide === 'EVEN' ? 'DIGITEVEN' : 'DIGITODD');
    setField('eob_max_trades_value', 'NUM', String(maxTrades));

    const selectionBlock = blockById('eob_select_even_or_odd');
    for (const child of Array.from(selectionBlock.children)) {
        if (
            (child.localName === 'value' || child.localName === 'statement') &&
            ['IF1', 'DO1'].includes(child.getAttribute('name') ?? '')
        ) {
            selectionBlock.removeChild(child);
        }
    }
    const mutation = Array.from(selectionBlock.children)
        .find(child => child.localName === 'mutation');
    if (!mutation) throw new Error('Even Odd Beast XML is missing its side-selection setup.');
    mutation.removeAttribute('else');
    mutation.setAttribute('elseif', '0');

    return doc;
}

export function configureRiseFallSignalsBotXml(doc: Document, side: string, maxTrades = 50): Document {
    const selectedSide = String(side ?? '').trim().toUpperCase();
    if (selectedSide !== 'RISE' && selectedSide !== 'FALL') {
        throw new Error('Rise fall Signals bot V1 needs a RISE or FALL signal.');
    }
    if (!Number.isInteger(maxTrades) || maxTrades < 1 || maxTrades > 10000) {
        throw new Error('Maximum trades must be a whole number from 1 to 10,000.');
    }

    const contract = selectedSide === 'RISE' ? 'CALL' : 'PUT';
    const blocks = Array.from(doc.getElementsByTagName('block'));
    const blockById = (id: string): Element => {
        const block = blocks.find(candidate => candidate.getAttribute('id') === id);
        if (!block) throw new Error(`Rise fall Signals bot V1 base XML is missing the ${id} block.`);
        return block;
    };
    const setField = (blockId: string, fieldName: string, value: string) => {
        const block = blockById(blockId);
        const field = Array.from(block.getElementsByTagName('field'))
            .find(candidate => candidate.getAttribute('name') === fieldName);
        if (!field) throw new Error(`Rise fall Signals bot V1 base XML is missing ${fieldName} on ${blockId}.`);
        field.textContent = value;
    };

    const marketBlock = blockById('eob_market');
    for (const child of Array.from(marketBlock.children)) {
        if (
            child.localName === 'field' &&
            !['MARKET_LIST', 'SUBMARKET_LIST', 'SYMBOL_LIST'].includes(child.getAttribute('name') ?? '')
        ) {
            marketBlock.removeChild(child);
        }
    }
    setField('eob_trade_type', 'TRADETYPECAT_LIST', 'callput');
    setField('eob_trade_type', 'TRADETYPE_LIST', 'callput');
    setField('eob_contract_type', 'TYPE_LIST', contract);
    setField('eob_candle_interval', 'CANDLEINTERVAL_LIST', '60');
    setField('eob_trade_options', 'DURATIONTYPE_LIST', 's');
    setField('eob_even_signal', 'SIDE', selectedSide);
    setField('eob_purchase_even', 'PURCHASE_LIST', contract);
    setField('eob_max_trades_value', 'NUM', String(maxTrades));
    blockById('eob_purchase_even').setAttribute('type', 'purchase');

    const gate = blockById('eob_even_signal');
    gate.setAttribute('type', 'rise_fall_signals_entry_gate');
    for (const child of Array.from(gate.children)) {
        if (child.localName === 'field' && child.getAttribute('name') !== 'SIDE') {
            gate.removeChild(child);
        }
    }

    const selectionBlock = blockById('eob_select_even_or_odd');
    for (const child of Array.from(selectionBlock.children)) {
        if (
            (child.localName === 'value' || child.localName === 'statement') &&
            ['IF1', 'DO1'].includes(child.getAttribute('name') ?? '')
        ) {
            selectionBlock.removeChild(child);
        }
    }
    const mutation = Array.from(selectionBlock.children)
        .find(child => child.localName === 'mutation');
    if (!mutation) throw new Error('Rise fall Signals bot V1 base XML is missing its entry-gate setup.');
    mutation.removeAttribute('else');
    mutation.setAttribute('elseif', '0');

    for (const field of Array.from(doc.getElementsByTagName('field'))) {
        if (field.getAttribute('name') === 'TEXT') {
            field.textContent = (field.textContent ?? '').replace(/Even Odd Beast/g, 'Rise fall Signals bot V1');
        }
    }
    return doc;
}

export function configureMatchesKingBotXml(doc: Document, settings: MatchesKingBotSettings): Document {
    if (
        !Array.isArray(settings.digits) ||
        settings.digits.length < 1 ||
        settings.digits.length > 10 ||
        new Set(settings.digits).size !== settings.digits.length ||
        !settings.digits.every(digit => Number.isInteger(digit) && digit >= 0 && digit <= 9)
    ) {
        throw new Error('Matches King needs between 1 and 10 match digits.');
    }
    if (settings.useVirtualHook && (
        !Number.isInteger(settings.virtualLossThreshold) ||
        settings.virtualLossThreshold < 1 ||
        settings.virtualLossThreshold > 100
    )) {
        throw new Error('Matches King Virtual Hook needs a loss threshold from 1 to 100.');
    }
    for (const [label, value] of [
        ['Stake', settings.stake],
        ['Take Profit', settings.takeProfit],
        ['Stop Loss', settings.stopLoss],
    ] as const) {
        if (!Number.isFinite(value) || value <= 0) {
            throw new Error(`${label} must be greater than zero.`);
        }
    }
    if (!Number.isFinite(settings.martingale) || settings.martingale < 1) {
        throw new Error('Martingale must be at least 1×.');
    }

    const strategy = Array.from(doc.getElementsByTagName('block'))
        .find(block => block.getAttribute('type') === 'matches_king_strategy');
    const market = Array.from(doc.getElementsByTagName('block'))
        .find(block => block.getAttribute('type') === 'trade_definition_market');
    if (!strategy || !market) {
        throw new Error('Matches King XML is missing its strategy or market settings.');
    }

    const setField = (block: Element, name: string, value: string | number) => {
        const field = Array.from(block.getElementsByTagName('field'))
            .find(candidate => candidate.getAttribute('name') === name);
        if (!field) throw new Error(`Matches King XML is missing ${name}.`);
        field.textContent = String(value);
    };

    setField(strategy, 'DIGIT_COUNT', settings.digits.length);
    setField(strategy, 'STAKE', settings.stake);
    setField(strategy, 'TAKE_PROFIT', settings.takeProfit);
    setField(strategy, 'STOP_LOSS', settings.stopLoss);
    setField(strategy, 'MARTINGALE', settings.martingale);
    for (let index = 0; index < settings.digits.length; index += 1) {
        setField(strategy, `DIGIT_${index + 1}`, settings.digits[index]);
    }
    setField(strategy, 'USE_VIRTUAL_HOOK', settings.useVirtualHook ? 'TRUE' : 'FALSE');
    setField(
        strategy,
        'VIRTUAL_LOSS_THRESHOLD',
        Number.isInteger(settings.virtualLossThreshold) ? settings.virtualLossThreshold : 2,
    );

    return doc;
}

/**
 * Applies a source-qualified signal's market, direction/barrier, risk values,
 * to bot #21. Entry-point blocks are removed so Run starts purchasing
 * immediately and later purchases continue on normal bot cycles.
 */
export function configureOverUnderBotXml(
    xmlText: string,
    settings: OverUnderBotSettings,
): Document {
    if (!OVER_UNDER_INDICATOR_MODES.includes(settings.mode)) {
        throw new Error('Choose one of the available Over/Under indicator setups.');
    }

    const positiveSettings: Array<[string, number]> = [
        ['Stake', settings.stake],
        ['Take Profit', settings.takeProfit],
        ['Stop Loss', settings.stopLoss],
    ];
    for (const [label, value] of positiveSettings) {
        if (!Number.isFinite(value) || value <= 0) {
            throw new Error(`${label} must be greater than zero.`);
        }
    }
    if (!Number.isFinite(settings.martingale) || settings.martingale < 1) {
        throw new Error('Martingale must be at least 1×.');
    }

    const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
    if (doc.getElementsByTagName('parsererror').length) {
        throw new Error('Over/Under bot XML could not be parsed.');
    }

    const namespace = doc.documentElement.namespaceURI;
    const create = (tag: string): Element =>
        namespace ? doc.createElementNS(namespace, tag) : doc.createElement(tag);
    const block = (type: string, id: string): Element => {
        const element = create('block');
        element.setAttribute('type', type);
        element.setAttribute('id', id);
        return element;
    };
    const field = (name: string, value: string | number): Element => {
        const element = create('field');
        element.setAttribute('name', name);
        element.textContent = String(value);
        return element;
    };
    const input = (tag: 'value' | 'statement', name: string, child: Element): Element => {
        const element = create(tag);
        element.setAttribute('name', name);
        element.appendChild(child);
        return element;
    };

    const blocks = Array.from(doc.getElementsByTagName('block'));
    const blockById = (id: string): Element => {
        const block = blocks.find(candidate => candidate.getAttribute('id') === id);
        if (!block) throw new Error(`Over/Under bot XML is missing the ${id} setting.`);
        return block;
    };
    const setField = (blockId: string, fieldName: string, value: string | number) => {
        const block = blockById(blockId);
        const fields = Array.from(block.getElementsByTagName('field'));
        const field = fields.find(candidate => candidate.getAttribute('name') === fieldName);
        if (!field) throw new Error(`Over/Under bot XML is missing ${fieldName} on ${blockId}.`);
        field.textContent = String(value);
    };

    const setup = getOverUnderIndicatorModeConfig(settings.mode);
    const side = settings.side ?? setup.side;
    const barrier = settings.barrier ?? setup.barrier;
    const validBarrier = side === 'OVER'
        ? Number.isInteger(barrier) && barrier >= 0 && barrier <= 8
        : Number.isInteger(barrier) && barrier >= 1 && barrier <= 9;
    if (!validBarrier) {
        throw new Error(side === 'OVER'
            ? 'Over barriers must be between 0 and 8.'
            : 'Under barriers must be between 1 and 9.');
    }
    const maxTrades = settings.maxTrades ?? 50;
    if (!Number.isInteger(maxTrades) || maxTrades < 1 || maxTrades > 10000) {
        throw new Error('Maximum trades must be a whole number from 1 to 10,000.');
    }
    // Trading mode enables immediate purchases as soon as the user presses Run.
    setField('ou_tm_init', 'NUM', 1);
    setField('ou_dir_text_val', 'TEXT', side);
    setField('ou_barrier_num', 'NUM', barrier);
    setField('ou_stake_num', 'NUM', settings.stake);
    setField('ou_initial_stake_num', 'NUM', settings.stake);
    setField('ou_tp_num', 'NUM', settings.takeProfit);
    setField('ou_mart_num', 'NUM', settings.martingale);
    setField('sl_ou_num', 'NUM', settings.stopLoss);
    setField('ou_max_trades_num', 'NUM', String(maxTrades));

    const entryPointInit = blockById('ou_ep_init');
    const entryPointNext = Array.from(entryPointInit.children)
        .find(child => child.localName === 'next');
    const entryPointChain = entryPointInit.parentElement;
    if (entryPointChain?.localName === 'next') {
        if (entryPointNext) entryPointChain.parentNode?.replaceChild(entryPointNext, entryPointChain);
        else entryPointChain.parentNode?.removeChild(entryPointChain);
    }
    const entryPointVariable = Array.from(doc.getElementsByTagName('variable'))
        .find(variable => variable.getAttribute('id') === 'ou_ep_id');
    if (entryPointVariable) entryPointVariable.parentNode?.removeChild(entryPointVariable);

    const intervalField = Array.from(doc.getElementsByTagName('field'))
        .find(candidate => candidate.getAttribute('name') === 'CANDLEINTERVAL_LIST');
    if (!intervalField) throw new Error('Over/Under bot XML is missing its one-minute candle setting.');
    intervalField.textContent = '60';

    const beforePurchase = blocks.find(candidate => candidate.getAttribute('type') === 'before_purchase');
    const beforePurchaseStack = beforePurchase
        ? Array.from(beforePurchase.children).find(child =>
            child.localName === 'statement' && child.getAttribute('name') === 'BEFOREPURCHASE_STACK',
        )
        : undefined;
    const runModeGate = blocks.find(candidate => candidate.getAttribute('id') === 'ou_tm_gate');
    const firstBeforePurchaseBlock = beforePurchaseStack
        ? Array.from(beforePurchaseStack.children).find(child => child.localName === 'block')
        : undefined;
    const runModePurchase = runModeGate
        ? Array.from(runModeGate.children).find(child =>
            child.localName === 'statement' && child.getAttribute('name') === 'DO0',
        )
        : undefined;
    const directionPurchaseGate = runModePurchase
        ? Array.from(runModePurchase.children).find(child => child.localName === 'block')
        : undefined;
    if (
        !beforePurchase ||
        !beforePurchaseStack ||
        firstBeforePurchaseBlock !== runModeGate ||
        !runModeGate ||
        !runModePurchase ||
        !directionPurchaseGate
    ) {
        throw new Error('Over/Under bot XML is missing its Run and purchase blocks.');
    }

    // The source board supplies the qualifying setup and market. Once Run is
    // pressed, #21 buys immediately; the inner direction branch still selects
    // the correct OVER or UNDER contract.
    Array.from(runModeGate.children)
        .filter(child => child.localName === 'statement' && child.getAttribute('name') === 'ELSE')
        .forEach(legacyScanner => runModeGate.removeChild(legacyScanner));
    const runModeMutation = Array.from(runModeGate.children)
        .find(child => child.localName === 'mutation');
    runModeMutation?.setAttribute('else', '0');

    return doc;
}

// ─── Per-bot patch maps ───────────────────────────────────────────────────────
// Block IDs sourced directly from each bot's INITIALIZATION chain.

export function getBotPatches(
    botId:      string,
    signal:     BotSignal,
    stake:      number,
    takeProfit: number,
    stopLoss:   number,
    martingale: number,
): BlockPatch[] {
    const digit = parseDigitFrom(signal.direction);   // prediction / entry for matches & differs
    const entry = parseDigitFrom(signal.entryPoint);  // entry point digit (Even Odd uses entryPoint)
    const martingaleLevel = Math.max(3, Math.min(10, Math.round(stopLoss / stake)));

    switch (botId) {
        case 'matches-signal':
            return [
                { blockId: '!BDtc{tIb5~vb#O@Ogky', numValue: digit },           // Prediction
                { blockId: 'Dww98I}prRuVxr_mn~}k',  numValue: stake },           // Stake
                { blockId: 'P@g)b:jeg|/F)mD8%X,w',  numValue: stake },           // InitialStake
                { blockId: 't0b1vxY9xaXc@*IwT7C{',  numValue: takeProfit },      // TakeProfit
                { blockId: 'tuMdgDH=EiDY~j.b%n;]',  numValue: martingaleLevel }, // MartingaleLevel
                { blockId: 'zHWiC2`O-~qH2R`7]FaG',  numValue: martingale },      // Martingale
                { blockId: 'ep_matches_init',         numValue: digit },           // entry point
            ];

        case 'differ-v2':
            return [
                { blockId: '%,Z?it?u3w,4)WTx2Hq:',  numValue: stake },      // stake
                { blockId: '/a.5Q3QDR2c)VR/XZvD-',  numValue: digit },      // entry point
                { blockId: 'ij(6Iu2cn[H}M;H3Y%9[',  numValue: digit },      // prediction
                { blockId: 's;EQ~zMi)cPYPc-kzha`',  numValue: martingale }, // martingale
                { blockId: ';N@3iS.2#]xK[5,E{gCO',  numValue: takeProfit }, // take profit
                { blockId: 'h~GA!H78SVi}._e5N:ur',   numValue: stopLoss },  // stop loss
            ];

        case 'even-odd-recovery':
        case 'even-odd-scanner': {
            // The bot uses: Stake += ABS(Stake) * B at each loss level.
            // So multiplier M corresponds to B = M - 1.
            // Block IDs eo_s2_b … eo_s10_b are <shadow> elements (patched via step 2b).
            const eoB = Math.max(0, martingale - 1);
            return [
                { blockId: 'eo_dir_init',            textValue: signal.direction.trim().toUpperCase() }, // Direction: EVEN or ODD
                { blockId: 'Wa]y_n3s-T4*h(bmYz+k',  numValue: stake },      // Stake
                { blockId: 'Z:R@MLC*=N3%meT)IuPt',   numValue: stopLoss },  // Max Loss
                { blockId: ':Vn+w]Y.(QKzgKKENIfo',   numValue: takeProfit }, // Target Profit
                { blockId: 'eo_ep_init_fixed',         numValue: entry },     // Entry point
                // Martingale multiplier — patched into shadow B values at each loss level.
                // Formula at every level: Stake += ABS(Stake) * B  →  B = M - 1
                // eo_s1_b is the FIRST loss level; it must be included or level-1
                // always fires with the hardcoded default B=1 (i.e. always ×2).
                { blockId: 'eo_s1_b',  numValue: eoB },
                { blockId: 'eo_s2_b',  numValue: eoB },
                { blockId: 'eo_s3_b',  numValue: eoB },
                { blockId: 'eo_s4_b',  numValue: eoB },
                { blockId: 'eo_s5_b',  numValue: eoB },
                { blockId: 'eo_s6_b',  numValue: eoB },
                { blockId: 'eo_s7_b',  numValue: eoB },
                { blockId: 'eo_s8_b',  numValue: eoB },
                { blockId: 'eo_s9_b',  numValue: eoB },
                { blockId: 'eo_s10_b', numValue: eoB },
            ];
        }

        case 'even-odd-beast': {
            return [
                { blockId: 'eob_set_stake', numValue: stake },
                { blockId: 'eob_set_martingale', numValue: martingale },
                { blockId: 'eob_set_take_profit', numValue: takeProfit },
                { blockId: 'eob_set_stop_loss', numValue: stopLoss },
            ];
        }

        case 'rise-fall-signals-v1': {
            return [
                { blockId: 'eob_set_stake', numValue: stake },
                { blockId: 'eob_set_martingale', numValue: martingale },
                { blockId: 'eob_set_take_profit', numValue: takeProfit },
                { blockId: 'eob_set_stop_loss', numValue: stopLoss },
            ];
        }

        case 'over-under-signal':
        case 'over-under-secret-weapon': {
            const dirText  = signal.direction.split(' ')[0].toUpperCase();
            const barrier  = parseDigitFrom(signal.direction);
            const entryPt  = parseDigitFrom(signal.entryPoint);
            return [
                { blockId: 'ou_dir_init',         textValue: dirText },
                { blockId: 'ou_barrier_init',      numValue: barrier },
                { blockId: 'ou_stake_init',        numValue: stake },
                { blockId: 'ou_initial_stake_init',numValue: stake },
                { blockId: 'ou_tp_init',           numValue: takeProfit },
                { blockId: 'ou_mart_level_init',   numValue: martingaleLevel },
                { blockId: 'ou_mart_init',         numValue: martingale },
                ...(botId === 'over-under-secret-weapon'
                    ? []
                    : [{ blockId: 'ou_ep_init', numValue: entryPt }]),
            ];
        }

        case 'elite-entry-scanner': {
            // Elite Entry Scanner Bot:
            //   - "Prediction before loss" = primary AI barrier (e.g. 1 for OVER 1)
            //   - "Prediction after loss"  = recovery barrier picked by AI from 2nd-best analysis
            //   - Contract type (DIGITOVER/DIGITUNDER) is patched separately via contractType param
            const primaryBarrier  = parseDigitFrom(signal.direction);
            const recoveryBarrier = signal.recoveryBarrier ?? primaryBarrier;
            const entryPt         = parseDigitFrom(signal.entryPoint);
            return [
                { blockId: '4$5m(H*{`c4#S-)o=;aV', numValue: primaryBarrier  }, // Prediction before loss
                { blockId: 'f;c!1^-bb9K7rQ{#3/l0', numValue: recoveryBarrier }, // Prediction after loss
                { blockId: '_aSBe^/).nS{bwLbiE9n',  numValue: entryPt         }, // Entrypoint-Digit
                { blockId: 'y-?,og][*D.g)z`wz~sr',  numValue: stake           }, // Stake
                { blockId: '9.jN~btog59cUwf8:lPl',  numValue: takeProfit      }, // Expected Profit
                { blockId: 'MpN0,W8A;joH2n#IXF@!',  numValue: stopLoss        }, // Stop Loss
                { blockId: ':y8AYtv{x`8LFslg8@Pc',  numValue: martingale      }, // Martingale Split
            ];
        }

        case 'over-destroyer': {
            // Over Destroyer Bot — PREDICTION 1 = "OVER" (primary barrier),
            // "UNDER PREDICTION" = recovery barrier used after the first loss.
            // Loss branch formula: STAKE = STAKE × MATINGALE  (multiplicative).
            // When Martingale is OFF the caller passes 0; but 0 would zero-out the
            // stake after a loss.  Clamp to 1 (×1 = no change) in that case.
            const primaryBarrier  = parseDigitFrom(signal.direction);
            const recoveryBarrier = signal.recoveryBarrier ?? primaryBarrier;
            const entryPt         = parseDigitFrom(signal.entryPoint);
            const destM           = martingale > 0 ? martingale : 1;
            // RECOVERY DIRECTION drives the if/else purchase block built into the bot XML.
            // Defaults to 'UNDER' (original Over Destroyer behaviour) when no choice is made.
            const recDir = signal.recoveryContractType === 'DIGITOVER' ? 'OVER' : 'UNDER';
            return [
                { blockId: 'Gg%p@Y?OHMC(yjmQxovG', numValue: primaryBarrier  }, // OVER (primary barrier)
                { blockId: 'b+#U5h8+OZ)rLx{!tpHW', numValue: recoveryBarrier }, // UNDER PREDICTION (recovery barrier)
                { blockId: 'dest_rec_dir_init_ov',  textValue: recDir         }, // RECOVERY DIRECTION: 'OVER'|'UNDER'
                { blockId: 'dest_ep_init',          numValue: entryPt         }, // Entry Point
                { blockId: ']~SrY@L1iu:F3H)e`G@.',  numValue: stake           }, // Stake
                { blockId: 'p84`5MQ~#2$;K~tmMi/Z',  numValue: stake           }, // Initial Stake
                { blockId: 'm|-pU=u@u#bdSa{:i4`M',  numValue: takeProfit      }, // Take Profit
                { blockId: 'HhFFo1CV-bJ!l|0*]9xP',  numValue: stopLoss        }, // Stop Loss
                { blockId: 'mFGMZRBBZt[SYAEOxi|F',  numValue: destM           }, // MATINGALE
                { blockId: 'dest_symlabel_init',    textValue: signal.symbolLabel }, // Journal: symbol label
            ];
        }

        case 'under-destroyer': {
            // Under Destroyer Bot — "UNDER PREDICTION" = primary barrier,
            // "OVER PREDICTION 2" = recovery barrier used after the first loss.
            // Same multiplicative loss formula as Over Destroyer — clamp 0→1.
            const primaryBarrier  = parseDigitFrom(signal.direction);
            const recoveryBarrier = signal.recoveryBarrier ?? primaryBarrier;
            const entryPt         = parseDigitFrom(signal.entryPoint);
            const destM           = martingale > 0 ? martingale : 1;
            // RECOVERY DIRECTION drives the if/else purchase block built into the bot XML.
            // Defaults to 'OVER' (original Under Destroyer behaviour) when no choice is made.
            const recUnDir = signal.recoveryContractType === 'DIGITUNDER' ? 'UNDER' : 'OVER';
            return [
                { blockId: 'Gg%p@Y?OHMC(yjmQxovG', numValue: primaryBarrier  }, // UNDER PREDICTION (primary barrier)
                { blockId: 'b+#U5h8+OZ)rLx{!tpHW', numValue: recoveryBarrier }, // OVER PREDICTION 2 (recovery barrier)
                { blockId: 'dest_rec_dir_init_un',  textValue: recUnDir       }, // RECOVERY DIRECTION: 'OVER'|'UNDER'
                { blockId: 'dest_ep_init',          numValue: entryPt         }, // Entry Point
                { blockId: ']~SrY@L1iu:F3H)e`G@.',  numValue: stake           }, // Stake
                { blockId: 'p84`5MQ~#2$;K~tmMi/Z',  numValue: stake           }, // Initial Stake
                { blockId: 'm|-pU=u@u#bdSa{:i4`M',  numValue: takeProfit      }, // Take Profit
                { blockId: 'HhFFo1CV-bJ!l|0*]9xP',  numValue: stopLoss        }, // Stop Loss
                { blockId: 'mFGMZRBBZt[SYAEOxi|F',  numValue: destM           }, // MATINGALE
                { blockId: 'dest_symlabel_init',    textValue: signal.symbolLabel }, // Journal: symbol label
            ];
        }

        default:
            return [];
    }
}

// ─── Raw XML cache ────────────────────────────────────────────────────────────
// Bot XML files are static assets (~50–200 KB each) served from /bots/. The
// HTTP round-trip + DOMParser pass costs 200–500 ms cold. Caching the raw text
// in memory makes every subsequent fetchAndPatchBot call effectively
// instantaneous — patching itself is sub-millisecond.

const rawXmlCache:    Map<string, string>          = new Map();
const inflightFetches: Map<string, Promise<string>> = new Map();

async function loadRawXml(botId: string): Promise<string> {
    const cached = rawXmlCache.get(botId);
    if (cached) return cached;

    const inflight = inflightFetches.get(botId);
    if (inflight) return inflight;

    const xmlPath = BOT_XML_PATHS[botId];
    if (!xmlPath) throw new Error(`Unknown bot id: ${botId}`);

    const p = (async () => {
        const res = await fetch(xmlPath);
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching bot XML (${xmlPath})`);
        const text = await res.text();
        rawXmlCache.set(botId, text);
        return text;
    })();

    inflightFetches.set(botId, p);
    try { return await p; }
    finally { inflightFetches.delete(botId); }
}

// Public — call this when the user opens the Save & Run modal (or earlier)
// so the XML is warm in memory by the time they click Run.
export function prefetchBotXml(botId: string): void {
    if (!BOT_XML_PATHS[botId]) return;
    if (rawXmlCache.has(botId) || inflightFetches.has(botId)) return;
    void loadRawXml(botId).catch(() => { /* silent — Run-time will surface errors */ });
}

// ─── Fetch, patch, and load into Blockly workspace ────────────────────────────
// Returns the patched Document so the caller can load it however it needs.

export async function fetchAndPatchBot(
    botId:      string,
    signal:     BotSignal,
    stake:      number,
    takeProfit: number,
    stopLoss:   number,
    martingale: number,
    duration:   number = 1,
    matchesKingSettings?: MatchesKingBotSettings,
): Promise<Document> {
    const rawXml  = await loadRawXml(botId);
    const patches = getBotPatches(botId, signal, stake, takeProfit, stopLoss, martingale);

    // Safety-net: for over_under signals that were saved without recoveryContractType
    // (e.g. from signal-engine before the fix), auto-derive the opposite direction.
    const effectiveCt    = signal.contractType;
    const effectiveRecCt = signal.recoveryContractType
        ?? (effectiveCt === 'DIGITUNDER' ? 'DIGITOVER'
          : effectiveCt === 'DIGITOVER'  ? 'DIGITUNDER'
          : undefined);

    let doc = patchBotXml(rawXml, signal.symbol, patches, duration, effectiveCt, effectiveRecCt, signal.symbolLabel);
    if (botId === 'over-under-secret-weapon') {
        const direction = signal.direction.trim().toUpperCase();
        const barrier = parseDigitFrom(direction);
        const isUnder = direction.startsWith('UNDER');
        const side = isUnder ? 'UNDER' : 'OVER';
        const sourceSide = signal.sourceSide ?? side;
        const mode = signal.indicatorMode ?? (isUnder
            ? barrier === 5 ? 'TSI_UNDER_5' : 'TSI_UNDER_6'
            : barrier === 5 ? 'MACD_OVER_5' : 'MACD_OVER_4');
        if (
            !OVER_UNDER_INDICATOR_MODES.includes(mode) ||
            getOverUnderIndicatorModeConfig(mode).side !== sourceSide
        ) {
            throw new Error('The Over/Under signal does not match one of the supported indicator setups.');
        }
        doc = configureOverUnderBotXml(new XMLSerializer().serializeToString(doc.documentElement), {
            mode,
            side,
            barrier,
            stake,
            takeProfit,
            stopLoss,
            martingale,
            maxTrades: signal.maxTrades ?? 50,
        });
    } else if (botId === 'over-destroyer' || botId === 'under-destroyer') {
        applyCandleCloseEntryGate(doc);
    } else if (botId === 'even-odd-scanner') {
        const side = String(signal.direction ?? '').trim().toUpperCase();
        const entryPoint = String(signal.entryPoint ?? '').trim().match(/^(?:DIGIT\s*)?([0-9])$/i);
        if (signal.market !== 'even_odd' || (side !== 'EVEN' && side !== 'ODD')) {
            throw new Error('Bot #11 requires an Even/Odd signal.');
        }
        if (!DERIV_CONTINUOUS_VOLATILITIES.some(symbol => symbol.code === signal.symbol)) {
            throw new Error('Bot #11 is limited to Continuous Volatility Indices.');
        }
        if (!entryPoint) {
            throw new Error('Bot #11 requires a single-digit entry point from 0 to 9.');
        }
    } else if (botId === 'even-odd-beast') {
        const side = signal.direction.trim().toUpperCase();
        if (signal.market !== 'even_odd' || (side !== 'EVEN' && side !== 'ODD')) {
            throw new Error('Even Odd Beast requires an Even/Odd setup signal.');
        }
        if (!DERIV_CONTINUOUS_VOLATILITIES.some(symbol => symbol.code === signal.symbol)) {
            throw new Error('Even Odd Beast signals are limited to Continuous Volatility Indices.');
        }
        doc = configureEvenOddBeastBotXml(
            doc,
            side,
            signal.maxTrades ?? 50,
            signal.evenOddStrategy === '4' ? 'STRATEGY_4'
                : signal.evenOddStrategy === '2' ? 'STRATEGY_2' : 'LOCKED',
        );
    } else if (botId === 'rise-fall-signals-v1') {
        const side = signal.direction.trim().toUpperCase();
        if (signal.market !== 'rise_fall' || (side !== 'RISE' && side !== 'FALL')) {
            throw new Error('Rise fall Signals bot V1 requires a Rise/Fall READY signal.');
        }
        if (!DERIV_VOLATILITIES.some(symbol => symbol.code === signal.symbol)) {
            throw new Error('Rise fall Signals bot V1 requires a supported volatility market.');
        }
        doc = configureRiseFallSignalsBotXml(doc, side, signal.maxTrades ?? 50);
    } else if (botId === 'matches-king') {
        if (signal.market !== 'matches_differs') {
            throw new Error('Matches King requires a Matches signal.');
        }
        if (!DERIV_CONTINUOUS_VOLATILITIES.some(symbol => symbol.code === signal.symbol)) {
            throw new Error('Matches King signals are limited to Continuous Volatility Indices.');
        }
        if (!matchesKingSettings) {
            throw new Error('Choose Matches King settings before starting the bot.');
        }
        doc = configureMatchesKingBotXml(doc, matchesKingSettings);
    }

    if (doc.querySelector('parsererror')) throw new Error('Bot XML parse error — check the bot file.');
    return doc;
}

/**
 * Import fetched bot XML through one guarded path.
 *
 * Dynamic dropdowns and custom blocks can run validation callbacks after
 * clearWorkspaceAndLoadFromXml returns. Without the guard, those callbacks
 * can dispose a root block while a bot launcher is switching tabs.
 */
export function loadPatchedBotIntoWorkspace(xmlText: string, workspace: any): void {
    const Blockly = (window as any).Blockly;
    if (!Blockly?.utils?.xml || !Blockly?.Xml || !workspace) {
        throw new Error('Blockly workspace is not ready.');
    }

    const dom = Blockly.utils.xml.textToDom(xmlText);
    const blockElements = Array.from(dom.querySelectorAll('block')) as Element[];
    if (!blockElements.length) {
        throw new Error('The selected bot does not contain any Blockly blocks.');
    }
    const rootTypes = new Set(
        (Array.from(dom.children) as Element[])
            .filter(element => element.tagName?.toLowerCase() === 'block')
            .map(element => element.getAttribute('type'))
    );
    const missingRootTypes = ['trade_definition', 'before_purchase', 'after_purchase'].filter(
        type => !rootTypes.has(type)
    );
    if (missingRootTypes.length) {
        throw new Error(`The selected bot is incomplete: missing ${missingRootTypes.join(', ')}.`);
    }

    const unsupportedTypes = [...new Set(
        blockElements
            .map(block => block.getAttribute('type'))
            .filter(type => type && !Object.prototype.hasOwnProperty.call(Blockly.Blocks, type))
    )];
    if (unsupportedTypes.length) {
        throw new Error(`This bot uses unsupported blocks: ${unsupportedTypes.slice(0, 4).join(', ')}`);
    }

    const eventGroup = `patched-bot-load-${Date.now()}`;
    const importGuard = acquireBlocklyXmlImportGuard();
    Blockly.Events.setGroup(eventGroup);
    let imported = false;
    try {
        Blockly.Xml.clearWorkspaceAndLoadFromXml(dom, workspace);
        workspace.cleanUp?.();
        workspace.clearUndo?.();
        scheduleWorkspaceReveal(workspace);
        imported = true;
    } finally {
        Blockly.Events.setGroup(false);
        if (imported) {
            importGuard.releaseAfter(BLOCKLY_XML_IMPORT_SETTLE_MS);
        } else {
            importGuard.release();
        }
    }
}

type BotDropdownOption = [string, string];

const normalizeOptions = (options: unknown): BotDropdownOption[] =>
    Array.isArray(options)
        ? options.filter(option => Array.isArray(option) && option.length >= 2)
            .map(option => [String(option[0]), String(option[1])])
        : [];

const ensureSelectedOption = (
    options: unknown,
    label: string,
    value: string,
): BotDropdownOption[] => {
    const normalized = normalizeOptions(options);
    if (!normalized.some(([, optionValue]) => optionValue === value)) {
        normalized.unshift([label, value]);
    }
    return normalized;
};

const updateSignalDropdown = (
    block: any,
    fieldName: string,
    value: string,
    options: BotDropdownOption[],
): void => {
    const field = block?.getField?.(fieldName);
    if (!field) throw new Error(`Signal bot is missing its ${fieldName} dropdown.`);

    if (typeof field.updateOptions === 'function') {
        field.updateOptions(options, {
            default_value: value,
            should_pretend_empty: true,
            should_trigger_event: false,
        });
    } else {
        // Headless workspace tests do not install Deriv's dropdown extension.
        field.menuGenerator_ = options;
        if (typeof field.setValue === 'function') field.setValue(value);
        else block.setFieldValue?.(value, fieldName);
    }

    const restoredValue = field.getValue?.() ?? block.getFieldValue?.(fieldName);
    if (restoredValue !== value) {
        throw new Error(`Signal bot did not select ${value} in ${fieldName}.`);
    }
};

/**
 * Signal templates use fixed synthetic-index contracts and configured
 * durations. Restore their already-patched choices synchronously so Save & Run
 * does not wait for remote dropdown hydration. The XML import guard remains
 * active independently to protect required Blockly roots from late events.
 */
function restoreSignalBotDropdowns(
    workspace: any,
    selections: Record<string, string[]>,
    tradeType: 'evenodd' | 'matchesdiffers' | 'overunder' | 'callput',
): void {
    const blocks = workspace?.getAllBlocks?.(false) ?? [];
    const findBlock = (type: string) => blocks.find((block: any) => block.type === type);
    const marketBlock = findBlock('trade_definition_market');
    const tradeTypeBlock = findBlock('trade_definition_tradetype');
    const contractTypeBlock = findBlock('trade_definition_contracttype');
    const durationBlock =
        findBlock('trade_definition_tradeoptions') ||
        findBlock('trade_definition_multiplier') ||
        findBlock('trade_definition_accumulator');
    const missingDefinitions = [
        ['trade_definition_market', marketBlock],
        ['trade_definition_tradetype', tradeTypeBlock],
        ['trade_definition_contracttype', contractTypeBlock],
        ['trade_definition_tradeoptions', durationBlock],
    ]
        .filter(([, block]) => !block)
        .map(([type]) => type);
    if (missingDefinitions.length) {
        throw new Error(`Signal bot is missing required setting block(s): ${missingDefinitions.join(', ')}.`);
    }

    const market = selections.MARKET_LIST?.[0] ?? 'synthetic_index';
    const submarket = selections.SUBMARKET_LIST?.[0] ?? 'random_index';
    const symbol = selections.SYMBOL_LIST?.[0];
    const category = selections.TRADETYPECAT_LIST?.[0] ?? 'digits';
    const selectedTradeType = selections.TRADETYPE_LIST?.[0] ?? tradeType;
    const contractType = selections.TYPE_LIST?.[0] ?? 'both';
    const durationUnit = selections.DURATIONTYPE_LIST?.[0] ?? 't';
    if (!symbol) throw new Error('Signal bot is missing its selected volatility market.');

    const activeSymbols = (ApiHelpers as any)?.instance?.active_symbols;
    const readOptions = (read: (() => unknown) | undefined, fallback: BotDropdownOption[]) => {
        try {
            const options = normalizeOptions(read?.());
            return options.length ? options : fallback;
        } catch {
            return fallback;
        }
    };
    const symbolLabel =
        DERIV_VOLATILITIES.find(item => item.code === symbol)?.label ?? symbol;

    updateSignalDropdown(
        marketBlock,
        'MARKET_LIST',
        market,
        ensureSelectedOption(
            readOptions(activeSymbols?.getMarketDropdownOptions?.bind(activeSymbols), []),
            'Derived',
            market,
        ),
    );
    updateSignalDropdown(
        marketBlock,
        'SUBMARKET_LIST',
        submarket,
        ensureSelectedOption(
            readOptions(
                activeSymbols?.getSubmarketDropdownOptions
                    ? () => activeSymbols.getSubmarketDropdownOptions(market)
                    : undefined,
                [],
            ),
            'Continuous Indices',
            submarket,
        ),
    );
    updateSignalDropdown(
        marketBlock,
        'SYMBOL_LIST',
        symbol,
        ensureSelectedOption(
            readOptions(
                activeSymbols?.getSymbolDropdownOptions
                    ? () => activeSymbols.getSymbolDropdownOptions(submarket)
                    : undefined,
                [],
            ),
            symbolLabel,
            symbol,
        ),
    );
    updateSignalDropdown(
        tradeTypeBlock,
        'TRADETYPECAT_LIST',
        category,
        ensureSelectedOption(TRADE_TYPE_CATEGORIES as BotDropdownOption[], 'Digits', category),
    );

    const tradeOptions =
        (TRADE_TYPES as unknown as Record<string, BotDropdownOption[]>)[category] ?? [];
    updateSignalDropdown(
        tradeTypeBlock,
        'TRADETYPE_LIST',
        selectedTradeType,
        ensureSelectedOption(tradeOptions, selectedTradeType, selectedTradeType),
    );

    const contractOptions = getContractTypeOptions('both', selectedTradeType) as BotDropdownOption[];
    const completeContractOptions = contractOptions.length > 1
        ? [['Both', 'both'] as BotDropdownOption, ...contractOptions]
        : contractOptions;
    updateSignalDropdown(
        contractTypeBlock,
        'TYPE_LIST',
        contractType,
        ensureSelectedOption(completeContractOptions, contractType, contractType),
    );

    const durationOptions = DURATIONS.map(duration => [duration.display, duration.unit] as BotDropdownOption);
    updateSignalDropdown(
        durationBlock,
        'DURATIONTYPE_LIST',
        durationUnit,
        ensureSelectedOption(durationOptions, 'Ticks', durationUnit),
    );

    const purchaseOptions = getContractTypeOptions(contractType, selectedTradeType) as BotDropdownOption[];
    const purchaseFields = blocks.filter((block: any) => block.getField?.('PURCHASE_LIST'));
    const savedPurchaseValues = selections.PURCHASE_LIST ?? [];
    purchaseFields.forEach((block: any, index: number) => {
        const value = savedPurchaseValues[index] || block.getFieldValue?.('PURCHASE_LIST');
        if (!value) return;
        updateSignalDropdown(
            block,
            'PURCHASE_LIST',
            value,
            ensureSelectedOption(purchaseOptions, value, value),
        );
    });
}

/**
 * Restores and validates #21's fixed digit-contract selections synchronously.
 * The standard workspace loader still uses API-backed hydration; this signal
 * path already knows every selected field and must not block Run on it.
 */
export async function restoreOverUnderWorkspaceSymbol(
    workspace: any,
    symbol: string,
    savedSelections?: Record<string, string[]>,
): Promise<void> {
    const Blockly = (window as any).Blockly;
    if (!Blockly?.Events || !workspace || !symbol) {
        throw new Error('The DBot workspace is not ready for the selected volatility.');
    }

    const expectedSelections = {
        ...savedSelections,
        MARKET_LIST: ['synthetic_index'],
        SUBMARKET_LIST: ['random_index'],
        SYMBOL_LIST: [symbol],
        TRADETYPECAT_LIST: ['digits'],
        TRADETYPE_LIST: ['overunder'],
        TYPE_LIST: ['both'],
        DURATIONTYPE_LIST: ['t'],
        PURCHASE_LIST: ['DIGITOVER', 'DIGITUNDER'],
    };
    restoreSignalBotDropdowns(workspace, expectedSelections, 'overunder');

    const getBlock = (type: string) =>
        workspace.getAllBlocks(true).find((block: any) => block.type === type);
    const requiredFields: Array<[string, string, string]> = [
        ['trade_definition_market', 'MARKET_LIST', 'synthetic_index'],
        ['trade_definition_market', 'SUBMARKET_LIST', 'random_index'],
        ['trade_definition_market', 'SYMBOL_LIST', symbol],
        ['trade_definition_tradetype', 'TRADETYPECAT_LIST', 'digits'],
        ['trade_definition_tradetype', 'TRADETYPE_LIST', 'overunder'],
        ['trade_definition_contracttype', 'TYPE_LIST', 'both'],
        ['trade_definition_tradeoptions', 'DURATIONTYPE_LIST', 't'],
    ];
    for (const [blockType, fieldName, expected] of requiredFields) {
        if (getBlock(blockType)?.getFieldValue(fieldName) !== expected) {
            throw new Error(`DBot did not restore #21's ${fieldName} selection. Keep the bot stopped and retry Save.`);
        }
    }

    const purchaseTypes = workspace.getAllBlocks(true)
        .filter((block: any) => block.getField?.('PURCHASE_LIST'))
        .map((block: any) => block.getFieldValue('PURCHASE_LIST'));
    if (
        purchaseTypes.length !== 2 ||
        purchaseTypes.slice().sort().join(',') !== ['DIGITOVER', 'DIGITUNDER'].sort().join(',')
    ) {
        throw new Error('DBot did not restore #21’s Over and Under purchase choices. Keep the bot stopped and retry Save.');
    }
}

export async function restoreEvenOddBeastWorkspace(
    workspace: any,
    symbol: string,
    side: string,
    savedSelections?: Record<string, string[]>,
    entryMode: 'LOCKED' | 'STRATEGY_2' | 'STRATEGY_4' = 'LOCKED',
): Promise<void> {
    const selectedSide = String(side ?? '').trim().toUpperCase();
    if (
        !workspace ||
        !DERIV_CONTINUOUS_VOLATILITIES.some(volatility => volatility.code === symbol) ||
        (selectedSide !== 'EVEN' && selectedSide !== 'ODD')
    ) {
        throw new Error('Even Odd Beast needs a Continuous Volatility market and a valid signal side.');
    }

    const contractType = selectedSide === 'EVEN' ? 'DIGITEVEN' : 'DIGITODD';
    const expectedSelections = {
        ...savedSelections,
        MARKET_LIST: ['synthetic_index'],
        SUBMARKET_LIST: ['random_index'],
        SYMBOL_LIST: [symbol],
        TRADETYPECAT_LIST: ['digits'],
        TRADETYPE_LIST: ['evenodd'],
        TYPE_LIST: ['both'],
        DURATIONTYPE_LIST: ['t'],
        PURCHASE_LIST: [contractType],
    };
    restoreSignalBotDropdowns(workspace, expectedSelections, 'evenodd');

    const getBlock = (type: string) =>
        workspace.getAllBlocks(true).find((block: any) => block.type === type);
    const requiredFields: Array<[string, string, string]> = [
        ['trade_definition_market', 'MARKET_LIST', 'synthetic_index'],
        ['trade_definition_market', 'SUBMARKET_LIST', 'random_index'],
        ['trade_definition_market', 'SYMBOL_LIST', symbol],
        ['trade_definition_tradetype', 'TRADETYPECAT_LIST', 'digits'],
        ['trade_definition_tradetype', 'TRADETYPE_LIST', 'evenodd'],
        ['trade_definition_contracttype', 'TYPE_LIST', 'both'],
        ['trade_definition_tradeoptions', 'DURATIONTYPE_LIST', 't'],
    ];
    for (const [blockType, fieldName, expected] of requiredFields) {
        if (getBlock(blockType)?.getFieldValue(fieldName) !== expected) {
            throw new Error(`DBot did not restore Even Odd Beast's ${fieldName} selection. Keep the bot stopped and retry.`);
        }
    }

    const signalBlock = workspace.getBlockById?.('eob_even_signal');
    if (
        signalBlock?.getFieldValue('SIDE') !== selectedSide ||
        signalBlock?.getFieldValue('MODE') !== entryMode
    ) {
        throw new Error('DBot did not keep the selected Even/Odd side and entry mode. Keep the bot stopped and retry.');
    }
    const purchaseTypes = workspace.getAllBlocks(true)
        .filter((block: any) => block.type === 'apollo_purchase2')
        .map((block: any) => block.getFieldValue('PURCHASE_LIST'));
    if (purchaseTypes.length !== 1 || purchaseTypes[0] !== contractType) {
        throw new Error('DBot did not keep the selected Even/Odd purchase type. Keep the bot stopped and retry.');
    }
}

export async function restoreEvenOddEntryScannerWorkspace(
    workspace: any,
    symbol: string,
    side: string,
    savedSelections?: Record<string, string[]>,
): Promise<void> {
    const selectedSide = String(side ?? '').trim().toUpperCase();
    if (
        !workspace ||
        !DERIV_CONTINUOUS_VOLATILITIES.some(volatility => volatility.code === symbol) ||
        (selectedSide !== 'EVEN' && selectedSide !== 'ODD')
    ) {
        throw new Error('Bot #11 needs a Continuous Volatility market and an EVEN or ODD signal.');
    }

    const contractType = selectedSide === 'EVEN' ? 'DIGITEVEN' : 'DIGITODD';
    restoreSignalBotDropdowns(workspace, {
        ...savedSelections,
        MARKET_LIST: ['synthetic_index'],
        SUBMARKET_LIST: ['random_index'],
        SYMBOL_LIST: [symbol],
        TRADETYPECAT_LIST: ['digits'],
        TRADETYPE_LIST: ['evenodd'],
        TYPE_LIST: ['both'],
        PURCHASE_LIST: [contractType],
    }, 'evenodd');

    const blocks = workspace.getAllBlocks?.(true) ?? [];
    const findBlock = (type: string) => blocks.find((block: any) => block.type === type);
    const requiredFields: Array<[string, string, string]> = [
        ['trade_definition_market', 'MARKET_LIST', 'synthetic_index'],
        ['trade_definition_market', 'SUBMARKET_LIST', 'random_index'],
        ['trade_definition_market', 'SYMBOL_LIST', symbol],
        ['trade_definition_tradetype', 'TRADETYPECAT_LIST', 'digits'],
        ['trade_definition_tradetype', 'TRADETYPE_LIST', 'evenodd'],
        ['trade_definition_contracttype', 'TYPE_LIST', 'both'],
    ];
    for (const [blockType, fieldName, expected] of requiredFields) {
        if (findBlock(blockType)?.getFieldValue(fieldName) !== expected) {
            throw new Error(`DBot did not restore Bot #11's ${fieldName} selection. Keep the bot stopped and retry.`);
        }
    }
}

export async function restoreRiseFallSignalsWorkspace(
    workspace: any,
    symbol: string,
    side: string,
    maxTrades: number,
    savedSelections?: Record<string, string[]>,
): Promise<void> {
    const selectedSide = String(side ?? '').trim().toUpperCase();
    if (
        !workspace ||
        !DERIV_VOLATILITIES.some(volatility => volatility.code === symbol) ||
        (selectedSide !== 'RISE' && selectedSide !== 'FALL') ||
        !Number.isInteger(maxTrades) ||
        maxTrades < 1 ||
        maxTrades > 10000
    ) {
        throw new Error('Rise fall Signals bot V1 needs a supported market, signal side, and trade limit.');
    }

    const contract = selectedSide === 'RISE' ? 'CALL' : 'PUT';
    const expectedSelections = {
        ...savedSelections,
        MARKET_LIST: ['synthetic_index'],
        SUBMARKET_LIST: ['random_index'],
        SYMBOL_LIST: [symbol],
        TRADETYPECAT_LIST: ['callput'],
        TRADETYPE_LIST: ['callput'],
        TYPE_LIST: [contract],
        DURATIONTYPE_LIST: ['s'],
        PURCHASE_LIST: [contract],
    };
    restoreSignalBotDropdowns(workspace, expectedSelections, 'callput');

    const getBlock = (type: string) =>
        workspace.getAllBlocks(true).find((block: any) => block.type === type);
    const requiredFields: Array<[string, string, string]> = [
        ['trade_definition_market', 'MARKET_LIST', 'synthetic_index'],
        ['trade_definition_market', 'SUBMARKET_LIST', 'random_index'],
        ['trade_definition_market', 'SYMBOL_LIST', symbol],
        ['trade_definition_tradetype', 'TRADETYPECAT_LIST', 'callput'],
        ['trade_definition_tradetype', 'TRADETYPE_LIST', 'callput'],
        ['trade_definition_contracttype', 'TYPE_LIST', contract],
        ['trade_definition_tradeoptions', 'DURATIONTYPE_LIST', 's'],
    ];
    for (const [blockType, fieldName, expected] of requiredFields) {
        if (getBlock(blockType)?.getFieldValue(fieldName) !== expected) {
            throw new Error(`DBot did not restore Rise/Fall Signals V1's ${fieldName}. Keep the bot stopped and retry.`);
        }
    }

    const gate = workspace.getBlockById?.('eob_even_signal');
    if (
        gate?.type !== 'rise_fall_signals_entry_gate' ||
        gate.getFieldValue('SIDE') !== selectedSide
    ) {
        throw new Error('DBot did not keep the selected Rise/Fall entry gate. Keep the bot stopped and retry.');
    }
    if (Number(workspace.getBlockById?.('eob_max_trades_value')?.getFieldValue('NUM')) !== maxTrades) {
        throw new Error('DBot did not keep the configured maximum trades. Keep the bot stopped and retry.');
    }
    const purchases = workspace.getAllBlocks(true)
        .filter((block: any) => block.type === 'purchase')
        .map((block: any) => block.getFieldValue('PURCHASE_LIST'));
    if (purchases.length !== 1 || purchases[0] !== contract) {
        throw new Error('DBot did not keep the selected Rise/Fall purchase type. Keep the bot stopped and retry.');
    }
}

export async function restoreMatchesKingWorkspaceSymbol(
    workspace: any,
    symbol: string,
    savedSelections?: Record<string, string[]>,
): Promise<void> {
    if (
        !workspace ||
        !DERIV_CONTINUOUS_VOLATILITIES.some(volatility => volatility.code === symbol)
    ) {
        throw new Error('Matches King needs a Continuous Volatility market and a ready DBot workspace.');
    }

    const expectedSelections = {
        ...savedSelections,
        MARKET_LIST: ['synthetic_index'],
        SUBMARKET_LIST: ['random_index'],
        SYMBOL_LIST: [symbol],
        TRADETYPECAT_LIST: ['digits'],
        TRADETYPE_LIST: ['matchesdiffers'],
        TYPE_LIST: ['DIGITMATCH'],
        DURATIONTYPE_LIST: ['t'],
    };
    restoreSignalBotDropdowns(workspace, expectedSelections, 'matchesdiffers');

    const getBlock = (type: string) =>
        workspace.getAllBlocks(true).find((block: any) => block.type === type);
    const requiredFields: Array<[string, string, string]> = [
        ['trade_definition_market', 'MARKET_LIST', 'synthetic_index'],
        ['trade_definition_market', 'SUBMARKET_LIST', 'random_index'],
        ['trade_definition_market', 'SYMBOL_LIST', symbol],
        ['trade_definition_tradetype', 'TRADETYPECAT_LIST', 'digits'],
        ['trade_definition_tradetype', 'TRADETYPE_LIST', 'matchesdiffers'],
        ['trade_definition_contracttype', 'TYPE_LIST', 'DIGITMATCH'],
        ['trade_definition_tradeoptions', 'DURATIONTYPE_LIST', 't'],
    ];
    for (const [blockType, fieldName, expected] of requiredFields) {
        if (getBlock(blockType)?.getFieldValue(fieldName) !== expected) {
            throw new Error(`DBot did not restore Matches King's ${fieldName} selection. Keep the bot stopped and retry.`);
        }
    }
}

/**
 * Starts #21 through DBot's normal Run handler and rejects if the handler did
 * not transition the panel into its running state.
 */
export async function runOverUnderSecretWeapon(runPanel: any): Promise<void> {
    if (typeof runPanel?.onRunButtonClick !== 'function') {
        throw new Error('DBot Builder could not start #21. Open Builder and try again.');
    }

    const isLoggedIn = runPanel.core?.client?.is_logged_in;
    await runPanel.onRunButtonClick();
    if (!runPanel.is_running) {
        if (isLoggedIn === false) {
            throw new Error('Your Deriv account is not connected to DBot. Reconnect the account, then try again.');
        }
        throw new Error('DBot blocked #21 from starting. Check the Builder log for highlighted or missing required blocks.');
    }
}
