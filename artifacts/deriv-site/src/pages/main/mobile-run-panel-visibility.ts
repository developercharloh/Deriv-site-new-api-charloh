import { DBOT_TABS } from '@/constants/bot-contents';

const primaryRunTabs = [DBOT_TABS.DASHBOARD, DBOT_TABS.BOT_BUILDER, DBOT_TABS.CHART];
const tabsWithoutRunPanel = [
    DBOT_TABS.AI_SIGNALS,
    DBOT_TABS.BULK_TRADER,
    DBOT_TABS.ADVANCED_DTRADER,
    DBOT_TABS.TRADING_VIEW,
];

export const shouldRenderMobileRunPanel = (activeTab: number, quickStrategyOpen: boolean) => {
    // The quick-strategy sheet overlays the primary tabs; it must not unmount the
    // persistent Run bar underneath it. Keep the same primary-tab behavior as desktop.
    if (primaryRunTabs.includes(activeTab)) return true;
    return !quickStrategyOpen && !tabsWithoutRunPanel.includes(activeTab);
};
