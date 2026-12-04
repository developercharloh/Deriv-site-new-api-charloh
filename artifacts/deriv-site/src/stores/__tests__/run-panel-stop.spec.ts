jest.mock('@/utils/store-helpers', () => ({
    helpers: {},
}));

import { contract_stages } from '@/constants/contract-stage';
import { ErrorTypes } from '@/external/bot-skeleton';
import RunPanelStore from '@/stores/run-panel-store';

describe('standard bot Stop control', () => {
    it('stops instead of restarting after a recoverable Strategy 2 journal error', () => {
        const dbot = {
            stopBot: jest.fn(),
            interpreter: {
                bot: {
                    tradeEngine: {
                        options: { shouldRestartOnError: true },
                    },
                },
            },
        };
        const journal = {
            active_bot_template_id: 'even-odd-beast',
            journal_filters: [],
            unfiltered_messages: [],
        };
        const summaryCard = {
            is_multiplier: false,
            clearContractUpdateConfigValues: jest.fn(),
        };
        const ui = {
            setAccountSwitcherDisabledMessage: jest.fn(),
            setPromptHandler: jest.fn(),
        };
        const runPanel = new RunPanelStore(
            { dbot, journal, summary_card: summaryCard, transactions: {} } as any,
            {
                client: { loginid: null },
                common: { is_socket_opened: false },
                ui,
            } as any
        );
        runPanel.setIsRunning(true);
        runPanel.setHasOpenContract(true);
        runPanel.error_type = ErrorTypes.RECOVERABLE_ERRORS;
        dbot.stopBot.mockImplementation(() => runPanel.onBotStopEvent());

        runPanel.onStopButtonClick();

        expect(dbot.stopBot).toHaveBeenCalledTimes(1);
        expect(runPanel.error_type).toBeUndefined();
        expect(runPanel.is_running).toBe(false);
        expect(runPanel.has_open_contract).toBe(false);
        expect(runPanel.is_stop_button_visible).toBe(false);
        expect(runPanel.contract_stage).toBe(contract_stages.NOT_RUNNING);
        runPanel.disposeReactionsFn();
    });
});
