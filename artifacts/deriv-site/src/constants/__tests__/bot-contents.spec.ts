import { DBOT_TABS, TAB_HASHES, TAB_IDS } from '../bot-contents';

describe('main tab positions', () => {
    it('places Bulk Trader between AI Signals and Free Bots', () => {
        expect(DBOT_TABS.BULK_TRADER).toBe(DBOT_TABS.AI_SIGNALS + 1);
        expect(DBOT_TABS.FREE_BOTS).toBe(DBOT_TABS.BULK_TRADER + 1);
        expect(TAB_IDS[DBOT_TABS.BULK_TRADER]).toBe('id-bulk-trader');
        expect(TAB_HASHES[DBOT_TABS.BULK_TRADER]).toBe('bulk_trader');
        expect(TAB_IDS).toHaveLength(TAB_HASHES.length);
    });
});
