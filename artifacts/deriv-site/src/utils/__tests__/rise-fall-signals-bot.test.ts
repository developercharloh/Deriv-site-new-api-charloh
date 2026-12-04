import fs from 'fs';
import path from 'path';
import { configureRiseFallSignalsBotXml, getBotPatches } from '../bot-patch';
import type { BotSignal } from '../bot-patch';

const readBaseXml = () => {
    const xmlPath = path.resolve(__dirname, '../../../public/bots/Even_Odd_Beast.xml');
    return new DOMParser().parseFromString(fs.readFileSync(xmlPath, 'utf8'), 'text/xml');
};

const readField = (doc: Document, blockId: string, fieldName: string) => {
    const block = Array.from(doc.getElementsByTagName('block'))
        .find(candidate => candidate.getAttribute('id') === blockId);
    return Array.from(block?.getElementsByTagName('field') ?? [])
        .find(field => field.getAttribute('name') === fieldName)
        ?.textContent?.trim();
};

describe('Rise fall Signals bot V1 XML setup', () => {
    it.each([
        ['RISE', 'CALL', 'FFF'],
        ['FALL', 'PUT', 'RRR'],
    ])('locks %s to %s and its corresponding entry pattern', (side, contract) => {
        const doc = configureRiseFallSignalsBotXml(readBaseXml(), side, 23);
        const gate = Array.from(doc.getElementsByTagName('block'))
            .find(block => block.getAttribute('id') === 'eob_even_signal');
        const selectionBlock = Array.from(doc.getElementsByTagName('block'))
            .find(block => block.getAttribute('id') === 'eob_select_even_or_odd');
        const purchases = Array.from(doc.getElementsByTagName('block'))
            .filter(block => block.getAttribute('type') === 'purchase');

        expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
        expect(readField(doc, 'eob_trade_type', 'TRADETYPECAT_LIST')).toBe('callput');
        expect(readField(doc, 'eob_trade_type', 'TRADETYPE_LIST')).toBe('callput');
        expect(readField(doc, 'eob_contract_type', 'TYPE_LIST')).toBe(contract);
        expect(readField(doc, 'eob_candle_interval', 'CANDLEINTERVAL_LIST')).toBe('60');
        expect(readField(doc, 'eob_trade_options', 'DURATIONTYPE_LIST')).toBe('s');
        expect(
            doc.querySelector(
                'block[id="eob_trade_options"] value[name="DURATION"] shadow field[name="NUM"]'
            )?.textContent
        ).toBe('1');
        expect(readField(doc, 'eob_max_trades_value', 'NUM')).toBe('23');
        expect(gate?.getAttribute('type')).toBe('rise_fall_signals_entry_gate');
        expect(readField(doc, 'eob_even_signal', 'SIDE')).toBe(side);
        expect(selectionBlock?.querySelector('value[name="IF1"]')).toBeNull();
        expect(selectionBlock?.querySelector('statement[name="DO1"]')).toBeNull();
        expect(purchases).toHaveLength(1);
        expect(readField(doc, 'eob_purchase_even', 'PURCHASE_LIST')).toBe(contract);
        expect(doc.documentElement.textContent).not.toContain('Even Odd Beast:');
    });

    it('patches all user-configured money settings into the reusable risk-control chain', () => {
        const signal: BotSignal = {
            symbol: '1HZ25V',
            symbolLabel: 'Volatility 25 (1s) Index',
            direction: 'RISE',
            entryPoint: 'FFF',
            confidence: 100,
            market: 'rise_fall',
        };
        const patches = getBotPatches('rise-fall-signals-v1', signal, 0.75, 12, 28, 1.8);

        expect(patches).toEqual([
            { blockId: 'eob_set_stake', numValue: 0.75 },
            { blockId: 'eob_set_martingale', numValue: 1.8 },
            { blockId: 'eob_set_take_profit', numValue: 12 },
            { blockId: 'eob_set_stop_loss', numValue: 28 },
        ]);
    });

    it('rejects a wrong side and an unsafe trade limit', () => {
        expect(() => configureRiseFallSignalsBotXml(readBaseXml(), 'CALL', 10)).toThrow('RISE or FALL');
        expect(() => configureRiseFallSignalsBotXml(readBaseXml(), 'RISE', 0)).toThrow('Maximum trades');
    });
});
