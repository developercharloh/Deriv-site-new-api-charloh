import { configureEvenOddBeastBotXml } from '../bot-patch';

const makeEvenOddXml = () => new DOMParser().parseFromString(`
    <xml>
        <block id="eob_even_signal">
            <field name="SIDE">EVEN</field>
            <field name="MODE">AUTO</field>
        </block>
        <block id="eob_purchase_even"><field name="PURCHASE_LIST">DIGITEVEN</field></block>
        <block id="eob_max_trades_value"><field name="NUM">50</field></block>
        <block id="eob_select_even_or_odd">
            <mutation elseif="1"></mutation>
            <value name="IF1"><block id="second-condition"></block></value>
            <statement name="DO1"><block id="second-purchase"></block></statement>
        </block>
    </xml>
`, 'text/xml');

describe('Even Odd bot entry-mode patching', () => {
    it('selects Strategy 2 mode while keeping the chosen side and trade cap', () => {
        const document = configureEvenOddBeastBotXml(makeEvenOddXml(), 'ODD', 7, 'STRATEGY_2');
        const block = (id: string) =>
            Array.from(document.getElementsByTagName('block')).find(item => item.getAttribute('id') === id);
        const getField = (id: string, name: string) =>
            Array.from(block(id)?.getElementsByTagName('field') ?? [])
                .find(element => element.getAttribute('name') === name)?.textContent;

        expect(getField('eob_even_signal', 'SIDE')).toBe('ODD');
        expect(getField('eob_even_signal', 'MODE')).toBe('STRATEGY_2');
        expect(getField('eob_purchase_even', 'PURCHASE_LIST')).toBe('DIGITODD');
        expect(getField('eob_max_trades_value', 'NUM')).toBe('7');
        expect(block('eob_select_even_or_odd')?.children.length).toBe(1);
    });

    it('keeps Strategy 1 on the locked setup mode by default', () => {
        const document = configureEvenOddBeastBotXml(makeEvenOddXml(), 'EVEN');
        const signalBlock = Array.from(document.getElementsByTagName('block'))
            .find(item => item.getAttribute('id') === 'eob_even_signal');
        const mode = Array.from(signalBlock?.getElementsByTagName('field') ?? [])
            .find(element => element.getAttribute('name') === 'MODE');

        expect(mode?.textContent).toBe('LOCKED');
    });

    it('selects Strategy 4 live-indicator mode and keeps the trade cap', () => {
        const document = configureEvenOddBeastBotXml(makeEvenOddXml(), 'EVEN', 9, 'STRATEGY_4');
        const block = Array.from(document.getElementsByTagName('block'))
            .find(item => item.getAttribute('id') === 'eob_even_signal');
        const mode = Array.from(block?.getElementsByTagName('field') ?? [])
            .find(element => element.getAttribute('name') === 'MODE');
        const maxTrades = Array.from(document.getElementsByTagName('block'))
            .find(item => item.getAttribute('id') === 'eob_max_trades_value');

        expect(mode?.textContent).toBe('STRATEGY_4');
        expect(maxTrades?.getElementsByTagName('field').item(0)?.textContent).toBe('9');
    });
});
