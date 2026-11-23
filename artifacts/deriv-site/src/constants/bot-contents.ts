type TTabsTitle = {
    [key: string]: string | number;
};

type TDashboardTabIndex = {
    [key: string]: number;
};

export const tabs_title: TTabsTitle = Object.freeze({
    WORKSPACE: 'Workspace',
    CHART: 'Chart',
});

export const DBOT_TABS: TDashboardTabIndex = Object.freeze({
    DASHBOARD: 0,
    BOT_BUILDER: 1,
    CHART: 2,
    TRADING_VIEW: 3,
    AI_SIGNALS: 4,
    BULK_TRADER: 5,
    FREE_BOTS: 6,
    AI_ANALYSIS: 7,
    ADVANCED_DTRADER: 8,
});

export const MAX_STRATEGIES = 10;

export const TAB_IDS = [
    'id-dbot-dashboard',
    'id-bot-builder',
    'id-charts',
    'id-trading-view',
    'id-ai-signals',
    'id-bulk-trader',
    'id-free-bots',
    'id-ai-analysis',
    'id-advanced-dtrader',
];

export const TAB_HASHES = [
    'dashboard',
    'bot_builder',
    'chart',
    'trading_view',
    'ai_signals',
    'bulk_trader',
    'free_bots',
    'ai_analysis',
    'advanced_dtrader',
] as const;

export const DEBOUNCE_INTERVAL_TIME = 500;
