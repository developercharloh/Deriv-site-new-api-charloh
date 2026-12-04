// @ts-nocheck — vendored bot code with known upstream type gaps; see AGENTS.md
import { action, computed, makeObservable, observable, reaction, runInAction } from 'mobx';
import { botNotification } from '@/components/bot-notification/bot-notification';
import { notification_message } from '@/components/bot-notification/bot-notification-utils';
import { generateOAuthURL, isSafari, mobileOSDetect, standalone_routes } from '@/components/shared';
import { contract_stages, TContractStage } from '@/constants/contract-stage';
import { run_panel } from '@/constants/run-panel';
import { ErrorTypes, MessageTypes, observer, unrecoverable_errors } from '@/external/bot-skeleton';
import { getSelectedTradeType } from '@/external/bot-skeleton/scratch/utils';
import { handleBackendError, isBackendError } from '@/utils/error-handler';
// import { journalError, switch_account_notification } from '@/utils/bot-notifications';
import GTM from '@/utils/gtm';
import { helpers } from '@/utils/store-helpers';
import { generateUrlWithRedirect } from '@/utils/url-redirect-utils';
import { EdgingProEngine, type EdgingProStatus } from '@/utils/edging-pro-engine';
import { MatchesKingEngine, type MatchesKingStatus } from '@/utils/matches-king-engine';
import { parseMatchesKingDigits } from '@/utils/matches-king-strategy';
import { getSmartOver2JournalScope, isRiseFallMasterBotIdentity } from '@/utils/bot-template-scope';
import type { EvenOddBeastAnalysis } from '@/utils/even-odd-beast-strategy';
import type { EvenOddStrategy2Analysis } from '@/utils/even-odd-strategy-2';
import type { DTPosition } from '@/utils/dtrader-engine';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { Buy, ProposalOpenContract } from '@deriv/api-types';
import { TStores } from '@deriv/stores/types';
import { localize } from '@deriv-com/translations';
import { TDbot } from 'Types';
import RootStore from './root-store';

export type TLastDigitsAnalysis = {
    market: string;
    condition: string;
    count: number;
    compareValue: number | string;
    digits: number[];
    result: boolean;
    status?: 'WAITING' | 'MET' | 'NOT MET';
    purchaseMapping?: string | null;
};

export type TSmartOver2Analysis = {
    market: string;
    journalScope?: string | null;
    version?: 'v3';
    count: number;
    digits: number[];
    lastThree: number[];
    entryWindowReady: boolean;
    entryWindowMatches: boolean;
    skipWindowReady: boolean;
    skipHighTriple: boolean;
    skipLowTriple: boolean;
    result: boolean;
    prediction?: number;
    useVirtualHook?: boolean;
    virtualLosses?: number;
    maxVirtualLosses?: number;
    waitingForVirtualHook?: boolean;
};

type TSmartOver2RecoveryEvent = {
    journalScope?: string | null;
    event?: string;
    message?: string;
    virtualTradeId?: string;
    outcome?: 'win' | 'loss';
    contractType?: string;
    prediction?: number;
    market?: string;
    entryEpoch?: number | null;
    settlementEpoch?: number | null;
    entrySpot?: number | string | null;
    exitSpot?: number | string | null;
};

type TEvenOddBeastAnalysis =
    | (Omit<EvenOddBeastAnalysis, 'reason'> & {
          market: string;
          journalScope?: string | null;
          reason: string;
          result: boolean;
          selectedSide?: 'EVEN' | 'ODD' | null;
      })
    | (Omit<EvenOddStrategy2Analysis, 'reason'> & {
          strategy: '2';
          market: string;
          journalScope?: string | null;
          reason: string;
          result: boolean;
          selectedSide?: 'EVEN' | 'ODD' | null;
          entryPattern?: string;
          entryPatternReady?: boolean;
          entryPointLatched?: boolean;
          completedRunCount?: number;
      });

export type TParityAnalysis = {
    market: string;
    count: number;
    evenPercentage: number;
    oddPercentage: number;
    sample: number[];
};

type TPurchaseMapping = {
    contractType: string;
    prediction: number | string | null;
    label: string;
};

export type TContractState = {
    buy?: Buy;
    contract?: ProposalOpenContract;
    data: number;
    id: string;
};

export default class RunPanelStore {
    root_store: RootStore;
    dbot: TDbot;
    core: TStores;
    disposeReactionsFn: () => void;
    timer: NodeJS.Timeout | null;

    constructor(root_store: RootStore, core: TStores) {
        makeObservable(this, {
            active_index: observable,
            contract_stage: observable,
            dialog_options: observable,
            has_open_contract: observable,
            is_running: observable,
            is_statistics_info_modal_open: observable,
            is_drawer_open: observable,
            is_dialog_open: observable,
            is_sell_requested: observable,
            run_id: observable,
            error_type: observable,
            show_bot_stop_message: observable,
            is_stop_button_visible: computed,
            is_stop_button_disabled: computed,
            is_clear_stat_disabled: computed,
            toggleDrawer: action,
            onBotSellEvent: action,
            setContractStage: action,
            setHasOpenContract: action,
            setIsRunning: action,
            onRunButtonClick: action,
            onPauseButtonClick: action,
            is_contract_buying_in_progress: observable,
             last_digits_analysis: observable,
             parity_analysis: observable,
             is_paused: observable,
            is_native_bot_stopping: observable,
             native_bot_stop_handler: observable,
             native_bot_pause_handler: observable,
            SetpurchaseInProgress: action,
            onStopButtonClick: action,
            onClearStatClick: action,
            clearStat: action,
            toggleStatisticsInfoModal: action,
            setActiveTabIndex: action,
            onCloseDialog: action,
            stopMyBot: action,
            closeMultiplierContract: action,
            showStopMultiplierContractDialog: action,
            showLoginDialog: action,
            showRealAccountDialog: action,
            showClearStatDialog: action,
            showIncompatibleStrategyDialog: action,
            showContractUpdateErrorDialog: action,
            registerBotListeners: action,
            registerReactions: action,
            onBotRunningEvent: action,
            onBotStopEvent: action,
            onBotReadyEvent: action,
            onBotTradeAgain: action,
            onContractStatusEvent: action,
            onClickSell: action,
            clear: action,
            onBotContractEvent: action,
            onError: action,
            onLastDigitsAnalysis: action.bound,
            onRiseFallTickAnalysis: action.bound,
            onSmartOver2Analysis: action.bound,
            onSmartOver2RecoveryEvent: action.bound,
            onParityAnalysis: action.bound,
             onPurchaseMapping: action.bound,
             onAdaptiveMomentumJournalLog: action.bound,
            clearLastDigitsAnalysis: action,
            showErrorMessage: action,
            switchToJournal: action,
            unregisterBotListeners: action,
            handleInvalidToken: action,
            preloadAudio: action,
            onMount: action,
            onUnmount: action,
             registerNativeBot: action,
             updateNativeBot: action,
             unregisterNativeBot: action,
             startNativeEdgingProBot: action,
            startNativeMatchesKingBot: action,
             onEdgingProJournalLog: action.bound,
        });

        this.root_store = root_store;
        this.dbot = this.root_store.dbot;
        this.core = core;
        this.disposeReactionsFn = this.registerReactions();
        this.timer = null;
    }

    active_index = 0;
    contract_stage: TContractStage = contract_stages.NOT_RUNNING;
    dialog_options = {};
    has_open_contract = false;
    is_running = false;
    is_statistics_info_modal_open = false;
    is_drawer_open = true;
    is_dialog_open = false;
    is_sell_requested = false;
    show_bot_stop_message = false;
    is_contract_buying_in_progress = false;
    is_paused = false;
    is_native_bot_stopping = false;
    native_bot_stop_handler: (() => void) | null = null;
    native_bot_pause_handler: ((paused: boolean) => void) | null = null;
    native_edging_pro_engine: EdgingProEngine | null = null;
    native_matches_king_engine: MatchesKingEngine | null = null;
    last_digits_analysis: TLastDigitsAnalysis | null = null;
    parity_analysis: TParityAnalysis | null = null;

    run_id = '';
    onOkButtonClick: (() => void) | null = null;
    onCancelButtonClick: (() => void) | null = null;

    // when error happens, if it is unrecoverable_errors we reset run-panel
    // we activate run-button and clear trade info and set the ContractStage to NOT_RUNNING
    // otherwise we keep opening new contracts and set the ContractStage to PURCHASE_SENT
    error_type: ErrorTypes | undefined = undefined;

    get is_stop_button_visible() {
        return this.is_running || this.has_open_contract;
    }

    get is_stop_button_disabled() {
        // Matches King can cancel unsent legs while buys are being priced.
        // The standard purchase-stage guard otherwise prevents Stop clicks.
        if (this.native_matches_king_engine && this.native_bot_stop_handler) {
            return this.is_native_bot_stopping;
        }
        if (this.is_contract_buying_in_progress) {
            return false;
        }
        return [contract_stages.PURCHASE_SENT as number, contract_stages.IS_STOPPING as number].includes(
            this.contract_stage
        );
    }

    get is_clear_stat_disabled() {
        const { journal, transactions } = this.root_store;

        return (
            this.is_running ||
            this.has_open_contract ||
            (journal.unfiltered_messages.length === 0 && transactions?.transactions?.length === 0)
        );
    }

    setShowBotStopMessage = (show_bot_stop_message: boolean) => {
        this.show_bot_stop_message = show_bot_stop_message;
        if (!show_bot_stop_message) return;
        const handleNotificationClick = () => {
            const contract_type = getSelectedTradeType();
            const baseUrl = `${standalone_routes.positions}?contract_type_bots=${contract_type}`;

            // Use generateUrlWithRedirect to add redirect parameter and account_type from localStorage
            const urlWithRedirect = generateUrlWithRedirect(baseUrl);
            window.location.assign(urlWithRedirect);
        };

        botNotification(notification_message().bot_stop, {
            label: localize('Reports'),
            onClick: handleNotificationClick,
        });
    };

    onRunButtonClick = async () => {
        let timer_counter = 1;
        if (window.sendRequestsStatistic) {
            performance.clearMeasures();
            // Log is sent every 10 seconds for 5 minutes
            this.timer = setInterval(() => {
                window.sendRequestsStatistic(true);
                performance.clearMeasures();
                if (timer_counter === 12) {
                    clearInterval(this.timer as NodeJS.Timeout);
                } else {
                    timer_counter++;
                }
            }, 10000);
        }
        const { summary_card } = this.root_store;
        const { client, ui } = this.core;
        const is_ios = mobileOSDetect() === 'iOS';
        this.dbot.saveRecentWorkspace();
        this.dbot.unHighlightAllBlocks();
        if (!client.is_logged_in) {
            this.showLoginDialog();
            return;
        }

        /**
         * Due to Apple's policy on cellular data usage in ios audioElement.play() should be initially called on
         * user action(e.g click/touch) to be downloaded, otherwise throws an error. Also it should be called
         * syncronously, so keep above await.
         */
        if (is_ios || isSafari()) this.preloadAudio();

        this.registerBotListeners();

        const hasMatchesKingStrategyBlock = window.Blockly?.derivWorkspace
            ?.getAllBlocks?.(true)
            ?.some((block: any) => block.type === 'matches_king_strategy');
        if (hasMatchesKingStrategyBlock) {
            ui?.setAccountSwitcherDisabledMessage(
                localize(
                    'Account switching is disabled while your bot is running. Please stop your bot before switching accounts.'
                )
            );
            runInAction(() => {
                summary_card.clear();
                this.clearLastDigitsAnalysis();
                this.toggleDrawer(true);
            });
            const started = this.startNativeMatchesKingBot();
            if (!started) this.unregisterBotListeners();
            this.setShowBotStopMessage(false);
            return;
        }

        const hasEdgingProStrategyBlock = window.Blockly?.derivWorkspace
            ?.getAllBlocks?.(true)
            ?.some((block: any) => block.type === 'edging_pro_strategy');
        if (hasEdgingProStrategyBlock) {
            ui?.setAccountSwitcherDisabledMessage(
                localize(
                    'Account switching is disabled while your bot is running. Please stop your bot before switching accounts.'
                )
            );
            runInAction(() => {
                summary_card.clear();
                this.clearLastDigitsAnalysis();
                this.toggleDrawer(true);
            });
            const started = this.startNativeEdgingProBot();
            if (!started) this.unregisterBotListeners();
            this.setShowBotStopMessage(false);
            return;
        }

        if (!this.dbot.shouldRunBot()) {
            this.unregisterBotListeners();
            return;
        }

        ui?.setAccountSwitcherDisabledMessage(
            localize(
                'Account switching is disabled while your bot is running. Please stop your bot before switching accounts.'
            )
        );
        runInAction(() => {
            this.setIsRunning(true);
            this.is_paused = false;
            ui.setPromptHandler(true);
            this.toggleDrawer(true);
            this.run_id = `run-${Date.now()}`;
            this.clearLastDigitsAnalysis();

            summary_card.clear();
            this.setContractStage(contract_stages.STARTING);
            this.dbot.runBot();
        });
        this.setShowBotStopMessage(false);
    };

    onStopButtonClick = () => {
        if (this.native_bot_stop_handler) {
            this.native_bot_stop_handler();
            return;
        }
        this.is_contract_buying_in_progress = false;
        const { is_multiplier } = this.root_store.summary_card;

        if (is_multiplier) {
            this.showStopMultiplierContractDialog();
        } else {
            this.stopBot();
        }
    };

    onPauseButtonClick = () => {
        if (this.is_native_bot_stopping) return;
        const nextPaused = !this.is_paused;
        if (this.native_bot_pause_handler) {
            this.native_bot_pause_handler(nextPaused);
            this.is_paused = nextPaused;
            return;
        }
        if (nextPaused) {
            this.dbot.pauseBot();
        } else {
            this.dbot.resumeBot();
        }
        this.is_paused = nextPaused;
    };

    onStopBotClick = () => {
        if (this.native_bot_stop_handler) {
            this.native_bot_stop_handler();
            return;
        }
        this.is_contract_buying_in_progress = false;

        const { is_multiplier } = this.root_store.summary_card;
        const { summary_card } = this.root_store;

        if (is_multiplier) {
            this.showStopMultiplierContractDialog();
        } else {
            this.stopBot();
            summary_card.clear();
            this.setShowBotStopMessage(true);
        }
    };

    stopBot = () => {
        const { ui } = this.core;

        // A manual stop must take precedence over the automatic restart path
        // for recoverable errors. The bot may emit `bot.stop` synchronously
        // from `dbot.stopBot()`.
        const had_error = this.error_type !== undefined;
        this.error_type = undefined;
        this.dbot.stopBot();
        this.is_paused = false;

        ui.setPromptHandler(false);

        if (had_error) {
            // when user click stop button when there is a error but bot is retrying
            this.setContractStage(contract_stages.NOT_RUNNING);
            ui.setAccountSwitcherDisabledMessage();
            this.setIsRunning(false);
        } else if (this.has_open_contract) {
            // when user click stop button when bot is running
            this.setContractStage(contract_stages.IS_STOPPING);
        } else {
            // when user click stop button before bot start running
            this.setContractStage(contract_stages.NOT_RUNNING);
            this.unregisterBotListeners();
            ui.setAccountSwitcherDisabledMessage();
            this.setIsRunning(false);
        }

        if (this.timer) {
            clearInterval(this.timer);
        }
        if (window.sendRequestsStatistic) {
            window.sendRequestsStatistic(true);
            performance.clearMeasures();
        }
    };

    onClearStatClick = () => {
        this.showClearStatDialog();
    };

    clearStat = () => {
        const { summary_card, journal, transactions } = this.root_store;

        this.setIsRunning(false);
        this.is_paused = false;
        this.setHasOpenContract(false);
        this.clear();
        this.clearLastDigitsAnalysis();
        journal.clear();
        summary_card.clear();
        transactions.clear();
        this.setContractStage(contract_stages.NOT_RUNNING);
    };

    toggleStatisticsInfoModal = () => {
        this.is_statistics_info_modal_open = !this.is_statistics_info_modal_open;
    };

    toggleDrawer = (is_open: boolean) => {
        this.is_drawer_open = is_open;
    };

    setActiveTabIndex = (index: number) => {
        this.active_index = index;
    };

    onCloseDialog = () => {
        this.is_dialog_open = false;
    };

    stopMyBot = () => {
        const { summary_card, quick_strategy } = this.root_store;
        const { ui } = this.core;
        const { toggleStopBotDialog } = quick_strategy;

        ui.setPromptHandler(false);
        this.dbot.terminateBot();
        this.onCloseDialog();
        summary_card.clear();
        toggleStopBotDialog();
        if (this.timer) {
            clearInterval(this.timer);
        }
        if (window.sendRequestsStatistic) {
            window.sendRequestsStatistic(true);
            performance.clearMeasures();
        }
    };

    closeMultiplierContract = () => {
        const { quick_strategy } = this.root_store;
        const { toggleStopBotDialog } = quick_strategy;

        this.onClickSell();
        this.stopBot();
        this.onCloseDialog();
        toggleStopBotDialog();
    };

    showStopMultiplierContractDialog = () => {
        const { summary_card } = this.root_store;
        const { ui } = this.core;

        this.onOkButtonClick = () => {
            ui.setPromptHandler(false);
            this.dbot.terminateBot();
            if (this.timer) {
                clearInterval(this.timer);
            }
            if (window.sendRequestsStatistic) {
                window.sendRequestsStatistic(true);
                performance.clearMeasures();
            }
            this.onCloseDialog();
            summary_card.clear();
        };
        this.onCancelButtonClick = () => {
            this.onClickSell();
            this.stopBot();
            this.onCloseDialog();
        };
        this.dialog_options = {
            title: localize('Keep your current contract?'),
            message: helpers.keep_current_contract,
            ok_button_text: localize('Keep my contract'),
            cancel_button_text: localize('Close my contract'),
        };
        this.is_dialog_open = true;
    };

    showLoginDialog = () => {
        // Only allow closing through the buttons
        this.onOkButtonClick = () => {
            generateOAuthURL('registration').then(url => {
                if (url) window.location.replace(url);
            });
            this.is_dialog_open = false;
        };
        this.onCancelButtonClick = () => {
            this.is_dialog_open = false;
        };
        this.dialog_options = {
            title: localize('You are not logged in'),
            message: localize('Please log in or sign up to start trading with us.'),
            ok_button_text: localize('Sign up'),
            cancel_button_text: localize('Log in'),
            dismissable: false,
            is_closed_on_cancel: false,
        };
        this.is_dialog_open = true;
    };

    showRealAccountDialog = () => {
        this.onOkButtonClick = this.onCloseDialog;
        this.onCancelButtonClick = null;
        this.dialog_options = {
            title: localize("Deriv Bot isn't quite ready for real accounts"),
            message: localize('Please switch to your demo account to run your Deriv Bot.'),
        };
        this.is_dialog_open = true;
    };

    showClearStatDialog = () => {
        this.onOkButtonClick = () => {
            this.clearStat();
            this.onCloseDialog();
        };
        this.onCancelButtonClick = this.onCloseDialog;
        this.dialog_options = {
            title: localize('Are you sure?'),
            message: localize(
                'This will clear all data in the summary, transactions, and journal panels. All counters will be reset to zero.'
            ),
        };
        this.is_dialog_open = true;
    };

    showIncompatibleStrategyDialog = () => {
        this.onOkButtonClick = this.onCloseDialog;
        this.onCancelButtonClick = null;
        this.dialog_options = {
            title: localize('Import error'),
            message: localize('This strategy is currently not compatible with Deriv Bot.'),
        };
        this.is_dialog_open = true;
    };

    showContractUpdateErrorDialog = (message?: string) => {
        this.onOkButtonClick = this.onCloseDialog;
        this.onCancelButtonClick = null;
        this.dialog_options = {
            title: localize('Contract Update Error'),
            message,
        };
        this.is_dialog_open = true;
    };

    registerBotListeners = () => {
        const { summary_card, transactions } = this.root_store;

        observer.register('bot.running', this.onBotRunningEvent);
        observer.register('bot.sell', this.onBotSellEvent);
        observer.register('bot.stop', this.onBotStopEvent);
        observer.register('bot.bot_ready', this.onBotReadyEvent);
        observer.register('bot.click_stop', this.onStopButtonClick);
        observer.register('bot.trade_again', this.onBotTradeAgain);
        observer.register('contract.status', this.onContractStatusEvent);
        observer.register('bot.contract', this.onBotContractEvent);
        observer.register('bot.contract', summary_card.onBotContractEvent);
        observer.register('bot.contract', transactions.onBotContractEvent);
        observer.register('bot.stop_button_click', this.onStopBotClick);
        observer.register('Error', this.onError);
        observer.register('bot.setPurchaseInProgress', this.SetpurchaseInProgress);
    };

    SetpurchaseInProgress = () => {
        return (this.is_contract_buying_in_progress = true);
    };

    registerReactions = () => {
        const { client, common } = this.core;
        // eslint-disable-next-line prefer-const
        let disposeIsSocketOpenedListener: (() => void) | undefined, disposeLogoutListener: (() => void) | undefined;

        const registerIsSocketOpenedListener = () => {
            // TODO: fix notifications
            if (common.is_socket_opened) {
                disposeIsSocketOpenedListener = reaction(
                    () => client.loginid,
                    loginid => {
                        if (loginid && this.is_running) {
                            // TODO: fix notifications
                            // notifications.addNotificationMessage(switch_account_notification());
                        }
                        this.dbot.terminateBot();
                        this.unregisterBotListeners();
                    }
                );
            } else if (typeof disposeLogoutListener === 'function') {
                disposeLogoutListener();
            }
        };

        registerIsSocketOpenedListener();

        disposeLogoutListener = reaction(
            () => common.is_socket_opened,
            () => registerIsSocketOpenedListener()
        );

        const disposeStopBotListener = reaction(
            () => !this.is_running,
            () => {
                if (!this.is_running) this.setContractStage(contract_stages.NOT_RUNNING);
            }
        );

        return () => {
            if (typeof disposeIsSocketOpenedListener === 'function') {
                disposeIsSocketOpenedListener();
            }

            if (typeof disposeLogoutListener === 'function') {
                disposeLogoutListener();
            }

            if (typeof disposeStopBotListener === 'function') {
                disposeStopBotListener();
            }
        };
    };

    onBotRunningEvent = () => {
        this.setHasOpenContract(true);

        // prevent new version update
        const ignore_new_version = new Event('IgnorePWAUpdate');
        document.dispatchEvent(ignore_new_version);
    };

    onBotSellEvent = () => {
        this.is_sell_requested = true;
    };

    onBotStopEvent = () => {
        const { summary_card } = this.root_store;
        const { ui } = this.core;
        const indicateBotStopped = () => {
            this.error_type = undefined;
            this.setContractStage(contract_stages.NOT_RUNNING);
            ui.setAccountSwitcherDisabledMessage();
            this.unregisterBotListeners();
        };
        if (this.error_type === ErrorTypes.RECOVERABLE_ERRORS) {
            // Bot should indicate it started in below cases:
            // - When error happens it's a recoverable error
            const { shouldRestartOnError = false, timeMachineEnabled = false } =
                this.dbot?.interpreter?.bot?.tradeEngine?.options ?? {};
            const is_bot_recoverable = shouldRestartOnError || timeMachineEnabled;

            if (is_bot_recoverable) {
                this.error_type = undefined;
                this.setContractStage(contract_stages.PURCHASE_SENT);
            } else {
                this.setIsRunning(false);
                indicateBotStopped();
            }
        } else if (this.error_type === ErrorTypes.UNRECOVERABLE_ERRORS) {
            // Bot should indicate it stopped in below cases:
            // - When error happens and it's an unrecoverable error
            this.setIsRunning(false);
            indicateBotStopped();
        } else if (this.has_open_contract) {
            // Bot should indicate the contract is closed in below cases:
            // - When bot was running and an error happens
            this.setIsRunning(false);
            this.error_type = undefined;
            this.is_sell_requested = false;
            this.setContractStage(contract_stages.CONTRACT_CLOSED);
            ui.setAccountSwitcherDisabledMessage();
            this.unregisterBotListeners();
        } else {
            // A terminal stop event also needs to hide the stop controls when
            // there is no active contract to drive another status transition.
            this.setIsRunning(false);
            indicateBotStopped();
        }

        this.setHasOpenContract(false);

        summary_card.clearContractUpdateConfigValues();

        // listen for new version update
        const listen_new_version = new Event('ListenPWAUpdate');
        document.dispatchEvent(listen_new_version);
    };

    onBotReadyEvent = () => {
        this.setIsRunning(false);
        observer.unregisterAll('bot.bot_ready');
    };

    onBotTradeAgain = (is_trade_again: boolean) => {
        if (!is_trade_again) {
            this.stopBot();
        }
    };

    onContractStatusEvent = (contract_status: TContractState) => {
        switch (contract_status.id) {
            case 'contract.purchase_sent': {
                this.setContractStage(contract_stages.PURCHASE_SENT);
                break;
            }
            case 'contract.purchase_received': {
                this.is_contract_buying_in_progress = false;
                this.setContractStage(contract_stages.PURCHASE_RECEIVED);
                const { buy } = contract_status;
                const { is_virtual } = this.core.client;

                if (!is_virtual && buy) {
                    GTM?.pushDataLayer?.({ event: 'dbot_purchase', buy_price: buy.buy_price });
                }

                break;
            }
            case 'contract.sold': {
                this.is_sell_requested = false;
                this.setContractStage(contract_stages.CONTRACT_CLOSED);
                if (contract_status.contract) GTM.onTransactionClosed(contract_status.contract);
                break;
            }
            default:
                break;
        }
    };

    onClickSell = () => {
        const { is_multiplier } = this.root_store.summary_card;

        if (is_multiplier) {
            this.setContractStage(contract_stages.IS_STOPPING);
        }

        this.dbot.interpreter.bot.getInterface().sellAtMarket();
    };

    clear = () => {
        observer.emit('statistics.clear');
    };

    onBotContractEvent = (data: { is_sold?: boolean }) => {
        if (data?.is_sold) {
            this.is_sell_requested = false;
            this.setContractStage(contract_stages.CONTRACT_CLOSED);
        }
    };

    onError = (data: { error: any }) => {
        // data.error for API errors, data for code errors
        const error = data.error || data;
        if (unrecoverable_errors.includes(error.code)) {
            this.root_store.summary_card.clear();
            this.error_type = ErrorTypes.UNRECOVERABLE_ERRORS;
        } else {
            this.error_type = ErrorTypes.RECOVERABLE_ERRORS;
        }

        // Check if this error has subcode and code_args for proper mapping
        if (error.subcode && error.code_args) {
            const { getLocalizedErrorMessage } = require('@/constants/backend-error-messages');

            const details = {
                param1: error.code_args[0],
                param2: error.code_args[1],
                param3: error.code_args[2],
            };

            const localizedMessage = getLocalizedErrorMessage(error.subcode, details);
            this.showErrorMessage(localizedMessage, error);
            return;
        }

        // Use localized error message if it's a backend error, otherwise fallback to original message
        let error_message = error?.message;
        if (isBackendError(error)) {
            error_message = handleBackendError(error);
        } else if (error?.code && typeof error.code === 'string') {
            // Handle errors that have a code but might not be structured as BackendError
            // This covers cases like "InvalidtoBuy" errors from bot-skeleton
            const backendError = {
                code: error.code,
                message: error.message,
                details: error.code_args ? { code_args: error.code_args } : error.details,
            };
            error_message = handleBackendError(backendError);
        }

        if (
            (error instanceof TypeError || error?.name === 'TypeError') &&
            typeof error?.stack === 'string' &&
            error_message
        ) {
            const stackFrames = error.stack.split('\n').slice(1, 4).join('\n');
            if (stackFrames) {
                error_message = `${error_message}\n${stackFrames}`;
            }
        }

        this.showErrorMessage(error_message, error);
    };

    showErrorMessage = (data: string | Error, originalError?: any) => {
        let processedMessage = data;

        // If it's a string with placeholder patterns, try to process it
        if (typeof data === 'string' && data.includes('[_')) {
            const { getLocalizedErrorMessage, getBackendErrorMessages } = require('@/constants/backend-error-messages');
            const errorMessages = getBackendErrorMessages();

            // Convert placeholders from [_1], [_2] format to {{param1}}, {{param2}} format for comparison
            const normalizedMessage = data.replace(/\[_(\d+)\]/g, '{{param$1}}');

            // Search through all error codes to find a match

            let matchedErrorCode: string | null = null;
            for (const [errorCode, errorTemplate] of Object.entries(errorMessages)) {
                if (typeof errorTemplate === 'string' && errorTemplate === normalizedMessage) {
                    matchedErrorCode = errorCode;
                    break;
                }
            }

            if (matchedErrorCode) {
                // If we have the original error with code_args, use those values
                if (originalError?.code_args && Array.isArray(originalError.code_args)) {
                    const details = {
                        param1: originalError.code_args[0],
                        param2: originalError.code_args[1],
                        param3: originalError.code_args[2],
                        param4: originalError.code_args[3],
                        param5: originalError.code_args[4],
                    };
                    processedMessage = getLocalizedErrorMessage(matchedErrorCode, details);
                } else {
                    processedMessage = getLocalizedErrorMessage(matchedErrorCode);
                }
            }
        }

        const { journal } = this.root_store;
        const { ui } = this.core;
        journal.onError(processedMessage);
        if (journal.journal_filters.some(filter => filter === MessageTypes.ERROR)) {
            this.toggleDrawer(true);
            this.setActiveTabIndex(run_panel.JOURNAL);
            ui.setPromptHandler(false);
        } else {
            // TODO: fix notifications
            // notifications.addNotificationMessage(journalError(this.switchToJournal));
            // notifications.removeNotificationMessage({ key: 'bot_error' });
        }
    };

    switchToJournal = () => {
        const { journal } = this.root_store;
        journal.journal_filters.push(MessageTypes.ERROR);
        this.setActiveTabIndex(run_panel.JOURNAL);
        this.toggleDrawer(true);

        // TODO: fix notifications
        // notifications.toggleNotificationsModal();
        // notifications.removeNotificationByKey({ key: 'bot_error' });
    };

    unregisterBotListeners = () => {
        observer.unregisterAll('bot.running');
        observer.unregisterAll('bot.sell');
        observer.unregisterAll('bot.stop');
        observer.unregisterAll('bot.bot_ready');
        observer.unregisterAll('bot.click_stop');
        observer.unregisterAll('bot.stop_button_click');
        observer.unregisterAll('bot.trade_again');
        observer.unregisterAll('contract.status');
        observer.unregisterAll('bot.contract');
        observer.unregisterAll('Error');
        observer.unregisterAll('bot.setPurchaseInProgress');
    };

    registerNativeBot = (stop_handler: () => void, pause_handler?: (paused: boolean) => void) => {
        this.native_bot_stop_handler = stop_handler;
        this.native_bot_pause_handler = pause_handler ?? null;
        this.is_paused = false;
        this.is_native_bot_stopping = false;
        this.run_id = `native-${Date.now()}`;
        this.setIsRunning(true);
        this.setHasOpenContract(false);
        this.setContractStage(contract_stages.STARTING);
        this.toggleDrawer(true);
        this.core.ui?.setPromptHandler(true);
    };

    updateNativeBot = (contract_stage: TContractStage, has_open_contract = false) => {
        if (!this.native_bot_stop_handler) return;
        this.setIsRunning(true);
        this.setHasOpenContract(has_open_contract);
        this.setContractStage(contract_stage);
    };

    unregisterNativeBot = () => {
        this.native_bot_stop_handler = null;
        this.native_bot_pause_handler = null;
        this.is_paused = false;
        this.is_native_bot_stopping = false;
        this.setHasOpenContract(false);
        this.setContractStage(contract_stages.NOT_RUNNING);
        this.setIsRunning(false);
        this.core.ui?.setPromptHandler(false);
        this.core.ui?.setAccountSwitcherDisabledMessage();
    };

    nativePositionToContractInfo = (position: DTPosition) => {
        const numericContractId = Number(position.contractId);
        const contractId = Number.isFinite(numericContractId) ? numericContractId : position.contractId;
        const now = new Date().toISOString();
        const completed = !position.isOpen;

        return {
            contract_id: contractId,
            transaction_ids: { buy: position.buyTransactionId ?? contractId },
            contract_type: position.contractType,
            underlying_symbol: position.symbol,
            currency: this.core.client.currency || 'USD',
            buy_price: position.buyPrice,
            payout: position.payout,
            bid_price: position.currentBid ?? undefined,
            profit: position.profit ?? 0,
            status: position.isOpen ? 'open' : position.isWin ? 'won' : 'lost',
            is_expired: completed,
            date_start: now,
            entry_spot: position.entrySpot ?? undefined,
            entry_tick: position.entrySpot ?? undefined,
            entry_tick_time: now,
            exit_spot: position.exitSpot ?? undefined,
            exit_tick: position.exitSpot ?? undefined,
            exit_tick_time: completed ? now : undefined,
            tick_count: 1,
            barrier: position.barrier ?? undefined,
            longcode: position.longcode,
        };
    };

    startNativeEdgingProBot = () => {
        const workspace = window.Blockly?.derivWorkspace;
        const blocks = workspace?.getAllBlocks?.(true) ?? [];
        const strategyBlock = blocks.find((block: any) => block.type === 'edging_pro_strategy');
        if (!strategyBlock) return false;
        if (this.native_edging_pro_engine) return true;

        const isInStatement = (rootType: string, inputName: string, target: any) => {
            const root = blocks.find((block: any) => block.type === rootType);
            let current = root?.getInputTargetBlock?.(inputName);
            while (current) {
                if (current === target) return true;
                current = current.getNextBlock?.();
            }
            return false;
        };
        const purchaseConditionBlock = blocks.find(
            (block: any) => block.type === 'edging_pro_purchase_condition'
        );
        if (
            !isInStatement('trade_definition', 'INITIALIZATION', strategyBlock) ||
            !isInStatement('before_purchase', 'BEFOREPURCHASE_STACK', purchaseConditionBlock)
        ) {
            this.onEdgingProJournalLog({
                message:
                    'Connect the Edging pro settings in Run once at start and its entry-condition block in Purchase conditions before running.',
                type: 'error',
            });
            return false;
        }

        this.run_id = `run-${Date.now()}`;
        const fieldNumber = (name: string, fallback: number) => {
            const value = Number(strategyBlock.getFieldValue(name));
            return Number.isFinite(value) ? value : fallback;
        };
        const marketBlock = workspace
            .getAllBlocks(true)
            .find((block: any) => block.type === 'trade_definition_market');
        const engine = new EdgingProEngine({
            symbol: marketBlock?.getFieldValue?.('SYMBOL_LIST') || '1HZ50V',
            currency: this.core.client.currency || 'USD',
            accountId: api_base.account_info?.loginid || this.core.client.loginid || undefined,
            initialStake: fieldNumber('STAKE', 0.5),
            martingale: fieldNumber('MARTINGALE', 2),
            takeProfit: fieldNumber('TAKE_PROFIT', 10),
            stopLoss: fieldNumber('STOP_LOSS', 30),
            lastX: Math.floor(fieldNumber('LAST_X', 4)),
            overPrediction: Math.floor(fieldNumber('OVER_PREDICTION', 5)),
            underPrediction: Math.floor(fieldNumber('UNDER_PREDICTION', 4)),
            useVirtualHook: strategyBlock.getFieldValue('USE_VIRTUAL_HOOK') === 'TRUE',
            virtualLossThreshold: Math.floor(fieldNumber('VIRTUAL_LOSS_THRESHOLD', 2)),
        });
        this.native_edging_pro_engine = engine;

        engine.onLog = entry => this.onEdgingProJournalLog(entry);
        engine.onVirtualSettlement = settlement => {
            this.root_store.transactions?.pushVirtualHookTransaction?.({
                ...settlement,
                journalScope: 'edging-pro',
                virtualTradeId: `edging-pro:${this.run_id}:${settlement.entryTickSerial}:${settlement.contractType}`,
            });
        };
        engine.onStatus = (status: EdgingProStatus) => {
            if (status === 'stopped' || status === 'idle' || status === 'error') {
                if (this.native_edging_pro_engine !== engine) return;
                this.native_edging_pro_engine = null;
                this.unregisterNativeBot();
                this.unregisterBotListeners();
                return;
            }

            const stage =
                status === 'buying'
                    ? contract_stages.PURCHASE_SENT
                    : status === 'waiting'
                      ? contract_stages.PURCHASE_RECEIVED
                      : status === 'scanning' || status === 'virtual'
                        ? contract_stages.RUNNING
                        : contract_stages.STARTING;
            this.updateNativeBot(stage, status === 'waiting');
        };
        engine.onPosition = position => {
            this.root_store.transactions.onBotContractEvent(
                this.nativePositionToContractInfo(position) as unknown as Parameters<
                    typeof this.root_store.transactions.onBotContractEvent
                >[0]
            );
        };

        if (!engine.start()) {
            if (this.native_edging_pro_engine === engine) this.native_edging_pro_engine = null;
            return false;
        }

        this.registerNativeBot(
            () => engine.stop(),
            paused => (paused ? engine.pause() : engine.resume())
        );
        this.updateNativeBot(contract_stages.RUNNING, false);
        return true;
    };

    onEdgingProJournalLog = (entry: { message?: string; type?: string }) => {
        const message = String(entry?.message || '');
        if (!message || /^Last \d+ consecutive digits:/.test(message)) return;
        this.root_store.journal.pushMessage(
            `[Edging pro] ${message}`,
            entry.type === 'error' ? MessageTypes.ERROR : MessageTypes.NOTIFY,
            'journal__text',
            { botTemplateId: 'edging-pro-engine' }
        );
    };

    startNativeMatchesKingBot = () => {
        const workspace = window.Blockly?.derivWorkspace;
        const blocks = workspace?.getAllBlocks?.(true) ?? [];
        const strategyBlock = blocks.find((block: any) => block.type === 'matches_king_strategy');
        if (!strategyBlock) return false;
        if (this.native_matches_king_engine) return true;

        const isInStatement = (rootType: string, inputName: string, target: any) => {
            const root = blocks.find((block: any) => block.type === rootType);
            let current = root?.getInputTargetBlock?.(inputName);
            while (current) {
                if (current === target) return true;
                current = current.getNextBlock?.();
            }
            return false;
        };
        const purchaseConditionBlock = blocks.find(
            (block: any) => block.type === 'matches_king_purchase_condition'
        );
        if (
            !isInStatement('trade_definition', 'INITIALIZATION', strategyBlock) ||
            !isInStatement('before_purchase', 'BEFOREPURCHASE_STACK', purchaseConditionBlock)
        ) {
            this.onMatchesKingJournalLog({
                message:
                    'Connect Matches King settings in Run once at start and its condition in Purchase conditions before running.',
                type: 'error',
            });
            return false;
        }

        const fieldNumber = (name: string, fallback: number) => {
            const value = Number(strategyBlock.getFieldValue(name));
            return Number.isFinite(value) ? value : fallback;
        };
        const digitCount = Number(strategyBlock.getFieldValue('DIGIT_COUNT'));
        if (!Number.isInteger(digitCount) || digitCount < 1 || digitCount > 10) {
            this.onMatchesKingJournalLog({ message: 'Choose between 1 and 10 digits to match.', type: 'error' });
            return false;
        }
        const digitsText = Array.from({ length: digitCount }, (_, index) =>
            String(strategyBlock.getFieldValue(`DIGIT_${index + 1}`) ?? '')
        ).join(',');
        let digits: number[];
        try {
            digits = parseMatchesKingDigits(digitsText);
        } catch (error: any) {
            this.onMatchesKingJournalLog({ message: error?.message || 'Choose one or more digits from 0 to 9.', type: 'error' });
            return false;
        }
        const marketBlock = blocks.find((block: any) => block.type === 'trade_definition_market');
        this.run_id = `run-${Date.now()}`;
        const engine = new MatchesKingEngine({
            symbol: marketBlock?.getFieldValue?.('SYMBOL_LIST') || '1HZ75V',
            currency: this.core.client.currency || 'USD',
            accountId: api_base.account_info?.loginid || this.core.client.loginid || undefined,
            digits,
            stake: fieldNumber('STAKE', 0.5),
            martingale: fieldNumber('MARTINGALE', 2),
            takeProfit: fieldNumber('TAKE_PROFIT', 10),
            stopLoss: fieldNumber('STOP_LOSS', 30),
            useVirtualHook: strategyBlock.getFieldValue('USE_VIRTUAL_HOOK') !== 'FALSE',
            virtualLossThreshold: Math.floor(fieldNumber('VIRTUAL_LOSS_THRESHOLD', 2)),
        });
        this.native_matches_king_engine = engine;

        engine.onLog = entry => this.onMatchesKingJournalLog(entry);
        engine.onVirtualSettlement = settlement => {
            this.root_store.transactions?.pushVirtualHookTransaction?.({
                ...settlement,
                journalScope: 'matches-king',
                virtualTradeId: `matches-king:${this.run_id}:${settlement.tickSerial}:${settlement.prediction}`,
            });
        };
        engine.onStatus = (status: MatchesKingStatus) => {
            if (status === 'stopped' || status === 'error') {
                if (this.native_matches_king_engine !== engine) return;
                this.native_matches_king_engine = null;
                this.unregisterNativeBot();
                this.unregisterBotListeners();
                return;
            }
            if (status === 'stopping') {
                this.is_native_bot_stopping = true;
                this.is_paused = false;
                this.updateNativeBot(contract_stages.IS_STOPPING, true);
                return;
            }
            const stage =
                status === 'buying'
                    ? contract_stages.PURCHASE_SENT
                    : status === 'waiting'
                      ? contract_stages.PURCHASE_RECEIVED
                      : status === 'scanning' || status === 'virtual'
                        ? contract_stages.RUNNING
                        : contract_stages.STARTING;
            this.updateNativeBot(stage, status === 'waiting');
        };
        engine.onPosition = position => {
            this.root_store.transactions.onBotContractEvent(
                this.nativePositionToContractInfo(position) as unknown as Parameters<
                    typeof this.root_store.transactions.onBotContractEvent
                >[0]
            );
        };

        if (!engine.start()) {
            if (this.native_matches_king_engine === engine) this.native_matches_king_engine = null;
            return false;
        }
        this.registerNativeBot(
            () => engine.stop(),
            paused => (paused ? engine.pause() : engine.resume())
        );
        this.updateNativeBot(contract_stages.RUNNING, false);
        return true;
    };

    onMatchesKingJournalLog = (entry: { message?: string; type?: string }) => {
        const message = String(entry?.message || '');
        if (!message) return;
        this.root_store.journal.pushMessage(
            `[Matches King] ${message}`,
            entry.type === 'error' ? MessageTypes.ERROR : MessageTypes.NOTIFY,
            'journal__text',
            { botTemplateId: 'matches-king' }
        );
    };

    setContractStage = (contract_stage: TContractStage) => {
        this.contract_stage = contract_stage;
    };

    setHasOpenContract = (has_open_contract: boolean) => {
        this.has_open_contract = has_open_contract;
    };

    setIsRunning = (is_running: boolean) => {
        this.is_running = is_running;
    };

    onLastDigitsAnalysis = (analysis: TLastDigitsAnalysis) => {
        if (analysis.condition === 'CONSECUTIVE_DIGITS_BETWEEN_4_AND_5') {
            const status = analysis.status || (analysis.result ? 'MET' : 'NOT MET');
            const resultText =
                status === 'WAITING' ? `WAITING (${analysis.digits.length}/${analysis.count})` : status;
            this.root_store.journal.updateEdgingProAnalysisMessage(
                `[Edging pro] Last ${analysis.count} digits on ${analysis.market || 'N/A'}: ` +
                    `[${analysis.digits.join(', ')}] · 4–5 condition: ${resultText}`
            );
            return;
        }

        // Update the live banner and Journal from the same event. Binary Matrix
        // evaluates several conditions asynchronously; keeping these writes in
        // one observer callback prevents the Journal from drifting behind the
        // banner when the next condition arrives.
        this.last_digits_analysis = { ...analysis };

        const conditionLabel = (() => {
            switch (analysis.condition) {
                case 'ALL_EVEN':
                    return 'all even';
                case 'ALL_ODD':
                    return 'all odd';
                case 'LESS_OR_EQUAL':
                    return `less than or equal to ${analysis.compareValue}`;
                case 'GREATER_OR_EQUAL':
                    return `greater than or equal to ${analysis.compareValue}`;
                default:
                    return analysis.condition;
            }
        })();

        this.root_store.journal.pushMessage(
            `Last Digits Analysis Market: ${analysis.market || 'N/A'} ` +
                `Condition: ${conditionLabel} ` +
                `Digits: [${analysis.digits.join(', ')}] ` +
                `Entry point: ${analysis.result ? 'HIT' : 'NOT HIT'} · ` +
                `Result: ${analysis.result ? '✅ CONDITIONS MET' : '❌ CONDITIONS NOT MET'}`,
            MessageTypes.NOTIFY,
            'journal__text'
        );
    };

    onRiseFallTickAnalysis = (analysis: {
        market?: string;
        side: 'RISE' | 'FALL';
        quote: string;
        epoch: number;
        candleTime: number;
        tickDirection: 'R' | 'F' | '=' | 'START';
        tickSequence: Array<{ direction: 'R' | 'F' | '=' | 'START'; quote: string }>;
        pattern: string | null;
        matches: boolean;
        triggered: boolean;
        latched: boolean;
    }) => {
        const activeJournalScope = getSmartOver2JournalScope(this.root_store.journal.active_bot_template_id);
        if (activeJournalScope !== 'rise-fall-master') return;

        const sideLabel = analysis.side === 'RISE' ? 'RISE' : 'FALL';
        const expectedPattern = analysis.side === 'RISE' ? 'FFF' : 'RRR';
        const tickLabels = analysis.tickSequence
            .map(tick => `${tick.direction}${tick.direction === 'START' ? '' : ` @ ${tick.quote}`}`)
            .join(' · ');
        const tickStatus = analysis.latched
            ? `CONTINUOUS ${sideLabel} entries active`
            : `Waiting for ${expectedPattern} to trigger ${sideLabel}`;
        const minuteLabel = new Date(analysis.candleTime * 1000).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
        });

        this.root_store.journal.updateRiseFallTickMessage(
            `[Rise/Fall Signals] Tick stream · ${analysis.market || 'N/A'} · ` +
                `${sideLabel} setup · 1-minute candle ${minuteLabel} · ` +
                `Ticks: ${tickLabels} · Latest: ${analysis.tickDirection} @ ${analysis.quote} · ${tickStatus}`,
            analysis.candleTime
        );

        if (analysis.triggered) {
            this.root_store.journal.pushMessage(
                `[Rise/Fall Signals] ${sideLabel} setup triggered by ${analysis.pattern} ticks. ` +
                    `Starting continuous ${sideLabel} entries without rechecking the setup.`,
                MessageTypes.NOTIFY,
                'journal__text',
                { botTemplateId: 'rise-fall-signals-v1' }
            );
        }
    };

    onEvenOddBeastAnalysis = (analysis: TEvenOddBeastAnalysis) => {
        const activeJournalScope = getSmartOver2JournalScope(this.root_store.journal.active_bot_template_id);
        if (analysis.journalScope !== 'even-odd-beast' || analysis.journalScope !== activeJournalScope) return;

        if (analysis.strategy === '2') {
            const selectedSide = analysis.selectedSide ?? analysis.signal;
            const sideLabel = selectedSide === 'EVEN' || selectedSide === 'ODD' ? selectedSide : 'WAIT';
            const parityPattern =
                analysis.entryPattern || (selectedSide === 'EVEN' ? 'OOE' : 'EEO');
            const reasonLabels: Record<string, string> = {
                waiting_for_candles: 'waiting for indicator history',
                stale_candle: 'waiting for the current candle',
                bandwidth_not_slender: 'Bollinger bands are not slender',
                rsi_out_of_range: 'RSI is outside the allowed zones',
                indicator_conditions_not_met: 'indicator conditions do not align',
                rsi_run_cap_reached: 'RSI-zone entry cap reached',
                contract_still_open: 'waiting for the open contract to settle',
                already_purchased_on_this_tick: 'already purchased on this broker tick',
                tick_digit_unavailable: 'waiting for the last digit',
                opposite_parity_run_not_met: `waiting for two or more ${sideLabel === 'EVEN' ? 'odd' : 'even'} digits`,
                waiting_for_parity_confirmation: `waiting for ${parityPattern} confirmation`,
                ready_even_after_parity_confirmation: 'parity entry confirmed',
                ready_odd_after_parity_confirmation: 'parity entry confirmed',
                ready_even_continuous: 'continuous entry after parity confirmation',
                ready_odd_continuous: 'continuous entry after parity confirmation',
            };
            const resultLabel = analysis.result
                ? `READY TO BUY ${sideLabel}`
                : `WAIT · ${reasonLabels[analysis.reason] || analysis.reason}`;
            const parityStatus = analysis.entryPointLatched
                ? `${parityPattern} locked for continuous entries`
                : `${parityPattern} ${analysis.entryPatternReady ? 'confirmed' : 'pending'}`;
            const rsiLabel = Number.isFinite(analysis.rsi) ? analysis.rsi : 'waiting';
            const message =
                `[Even Odd Strategy 2] Status · ${analysis.market || 'N/A'} · ${sideLabel} · ` +
                `${String(analysis.priceVsMiddle ?? 'WAITING').toLowerCase()} Bollinger middle · ` +
                `bands ${analysis.bandIsSlender ? 'slender' : 'not slender'} · ` +
                `RSI ${rsiLabel} (${analysis.rsiZone || 'outside allowed zones'}) · ` +
                `MACD ${analysis.macdTrend} (${analysis.macdHistogram ?? 'waiting'}) · ` +
                `${parityStatus} · ` +
                `entries ${analysis.completedRunCount ?? 0}/${analysis.runCap} · ${resultLabel}`;
            this.root_store.journal.updateEvenOddBeastAnalysisMessage(message);
            return;
        }

        const digitStatus =
            analysis.candleDigit === null || analysis.movingAverageDigit === null
                ? 'waiting for decimal digits'
                : analysis.matchedDigit === null
                  ? `digit mismatch ${analysis.candleDigit}/${analysis.movingAverageDigit}`
                  : `matched digit ${analysis.matchedDigit} (${analysis.matchedDigit % 2 === 0 ? 'EVEN' : 'ODD'})`;
        const macdTone =
            Number(analysis.macdHistogram) > 0 && analysis.macdTrend === 'RISING'
                ? 'DARK GREEN'
                : Number(analysis.macdHistogram) < 0 && analysis.macdTrend === 'FALLING'
                  ? 'DARK RED'
                  : 'NOT DARK';
        const reasonLabels: Record<string, string> = {
            waiting_for_candles: 'waiting for indicator history',
            stale_candle: 'waiting for the current candle',
            precision_unavailable: 'waiting for symbol precision',
            decimal_digits_do_not_match: 'candle and moving-average digits do not match',
            indicator_conditions_not_met: 'indicator conditions do not align',
            ready_even: 'Even setup is ready',
            ready_odd: 'Odd setup is ready',
            other_side_selected: `signal selects ${analysis.signal}; checking that side`,
            latched_setup_not_met: 'selected setup paused; waiting for it to return',
            already_purchased_this_tick: 'already purchased on this broker tick',
            contract_still_open: 'waiting for the open contract to settle',
        };
        const resultLabel = analysis.result
            ? `READY TO BUY ${analysis.signal}`
            : `SKIP · ${reasonLabels[analysis.reason] || analysis.reason}`;
        const selectedSideLabel = analysis.selectedSide ? ` · selected side ${analysis.selectedSide}` : '';
        const message =
            `[Even Odd Beast] Status · ${analysis.market || 'N/A'} · ${digitStatus}${selectedSideLabel} · ` +
            `${analysis.candleColor} candle ${String(analysis.priceVsMovingAverage ?? 'WAITING').toLowerCase()} MA · ` +
            `MA trend ${analysis.movingAverageTrend} · MACD ${macdTone} ` +
            `(${analysis.macdTrend}, ${analysis.macdHistogram ?? 'waiting'}) · ${resultLabel}`;

        this.root_store.journal.updateEvenOddBeastAnalysisMessage(message);
    };

    onSmartOver2Analysis = (analysis: TSmartOver2Analysis) => {
        const activeJournalScope = getSmartOver2JournalScope(this.root_store.journal.active_bot_template_id);
        if (!analysis.journalScope || analysis.journalScope !== activeJournalScope) return;

        if (analysis.version === 'v3') {
            const entryWindowStatus = !analysis.entryWindowReady
                ? `WAITING (need ${analysis.count})`
                : analysis.entryWindowMatches
                  ? 'MET'
                  : 'NOT MET';
            const virtualHookStatus = analysis.useVirtualHook
                ? `Virtual Hook: ${analysis.virtualLosses ?? 0}/${analysis.maxVirtualLosses ?? 0} consecutive losses`
                : 'Virtual Hook: OFF';
            const entryStatus = !analysis.result
                ? 'BLOCKED'
                : analysis.waitingForVirtualHook
                  ? 'WAITING FOR VIRTUAL LOSSES'
                  : `LIVE OVER ${analysis.prediction ?? 2} READY`;
            const message =
                `[Smart Over 2] Status · V3 · Market: ${analysis.market || 'N/A'} · ` +
                `Last ${analysis.count}: [${analysis.digits.join(', ')}] · ` +
                `every digit 3–6: ${entryWindowStatus} · Over prediction: ${analysis.prediction ?? 2} · ` +
                `${virtualHookStatus} · Entry: ${entryStatus}`;

            this.root_store.journal.updateSmartOver2AnalysisMessage(message);
            return;
        }

        const entryWindowStatus = !analysis.entryWindowReady
            ? `WAITING (need ${analysis.count})`
            : analysis.entryWindowMatches
              ? 'MET'
              : 'NOT MET';
        const highSkipStatus = !analysis.skipWindowReady
            ? 'WAITING (need 3)'
            : analysis.skipHighTriple
              ? 'MATCH — SKIP'
              : 'NO';
        const lowSkipStatus = !analysis.skipWindowReady
            ? 'WAITING (need 3)'
            : analysis.skipLowTriple
              ? 'MATCH — SKIP'
              : 'NO';
        const message =
            `[Smart Over 2] Status · Market: ${analysis.market || 'N/A'} · ` +
            `Last ${analysis.count}: [${analysis.digits.join(', ')}] · ` +
            `3–7 window: ${entryWindowStatus} · ` +
            `Latest 3 [${analysis.lastThree.join(', ')}] · ` +
            `all 7–9: ${highSkipStatus} · all 0–2: ${lowSkipStatus} · ` +
            `Entry: ${analysis.result ? 'ALLOWED' : 'BLOCKED'}`;

        this.root_store.journal.updateSmartOver2AnalysisMessage(message);
    };

    onSmartOver2RecoveryEvent = (event: TSmartOver2RecoveryEvent) => {
        // Transactions are account-wide; a completed virtual result must be
        // saved even when the Journal is currently showing another bot.
        if (event.event === 'virtual_settlement') {
            this.root_store.transactions?.pushVirtualHookTransaction?.(event);
        }

        const activeJournalScope = getSmartOver2JournalScope(this.root_store.journal.active_bot_template_id);
        if (!event.journalScope || event.journalScope !== activeJournalScope || !event.message) return;

        if (event.event === 'status') {
            this.root_store.journal.updateSmartOver2AnalysisMessage(event.message);
            return;
        }

        this.root_store.journal.pushMessage(event.message, MessageTypes.NOTIFY, 'journal__text');
    };

    onParityAnalysis = (analysis: TParityAnalysis) => {
        const previous = this.parity_analysis;
        this.parity_analysis = analysis;

        const hasChanged =
            !previous ||
            previous.market !== analysis.market ||
            previous.count !== analysis.count ||
            previous.evenPercentage !== analysis.evenPercentage ||
            previous.oddPercentage !== analysis.oddPercentage ||
            previous.sample.join(',') !== analysis.sample.join(',');

        if (hasChanged) {
            this.root_store.journal.pushMessage(
                `Even ${analysis.evenPercentage}% || Odd ${analysis.oddPercentage}% ` +
                    `Based on last ${analysis.count} ticks`,
                MessageTypes.NOTIFY,
                'journal__text'
            );
        }
    };

    onPurchaseMapping = (mapping: TPurchaseMapping) => {
        if (this.last_digits_analysis) {
            this.last_digits_analysis = {
                ...this.last_digits_analysis,
                purchaseMapping: mapping.label,
            };
        }

        this.root_store.journal.pushMessage(
            `Purchase mapping: ${mapping.label} ` +
                `(contract ${mapping.contractType}${mapping.prediction !== null ? `, prediction ${mapping.prediction}` : ''})`,
            MessageTypes.NOTIFY,
            'journal__text'
        );
    };

    onBinaryMatrixReanalysis = (data: { wins?: number }) => {
        const wins = Math.max(1, Number(data?.wins) || 1);
        this.root_store.journal.pushMessage(
            `[Binary Matrix] ${wins} wins reached — now re-analysing until Take Profit is hit.`,
            MessageTypes.NOTIFY,
            'journal__text'
        );
    };

    onVolatilityScan = (event: {
        event?: string;
        marketCount?: number;
        qualifiedCount?: number;
        minimumConfidence?: number;
        windowSize?: number;
        marketIndex?: number;
        marketTotal?: number;
        completedCount?: number;
        selected?: {
            symbol?: string;
            label?: string;
            signal?: string;
            confidence?: number;
            adx?: number;
            rsi?: number;
            macd?: number;
                minimumConfidence?: number;
                minimumAdx?: number;
                minimumRsi?: number;
                minimumMacd?: number;
                rsiOperator?: string;
                macdOperator?: string;
                conditionsPassed?: boolean;
            indicatorPassCount?: number;
        } | null;
        selectionPolicy?: string;
        rejected?: Array<{
            symbol?: string;
            label?: string;
            reason?: string;
            confidence?: number;
            adx?: number;
            rsi?: number;
            macd?: number;
        }>;
        market?: string;
        label?: string;
        diagnostic?: boolean;
        candidate?: boolean;
        signal?: string;
        confidence?: number;
        adx?: number;
        rsi?: number;
        macd?: number;
        qualifies?: boolean;
        minimumRsi?: number;
        minimumMacd?: number;
            availableConfidence?: number | null;
            minimumConfidence?: number | null;
            availableAdx?: number | null;
            minimumAdx?: number | null;
            availableRsi?: number | null;
            minimumRsi?: number | null;
            rsiOperator?: string;
            availableMacd?: number | null;
            minimumMacd?: number | null;
            macdOperator?: string;
            conditionsPassed?: boolean;
        reason?: string;
        contractType?: string;
        contractId?: string | number;
        buyPrice?: number;
            entryTick?: number | string;
            entryTickTime?: number | string;
        outcome?: string;
        profit?: number;
    }) => {
        const journal = this.root_store.journal;
        if (!isRiseFallMasterBotIdentity(journal.active_bot_template_id)) return;

        const number = (value: unknown, digits = 1) =>
            value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
                ? 'N/A'
                : Number(value).toFixed(digits);
        const conditionSummary = (values: {
                signal?: string;
                availableConfidence?: number | null;
                minimumConfidence?: number | null;
                availableAdx?: number | null;
                minimumAdx?: number | null;
                availableRsi?: number | null;
                minimumRsi?: number | null;
                rsiOperator?: string;
                availableMacd?: number | null;
                minimumMacd?: number | null;
                macdOperator?: string;
                conditionsPassed?: boolean;
                   indicatorPassCount?: number;
            }) => {
                const signal = String(values.signal || 'WAIT').toUpperCase();
                const directionalOperator = signal === 'PUT' ? '<' : signal === 'CALL' ? '>' : '—';
                const minimum = (value: unknown, digits = 1) =>
                    value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
                        ? 'N/A'
                        : Number(value).toFixed(digits);
                const result = (
                    available: unknown,
                    required: unknown,
                    operator: '>' | '<' | '>=' | '—',
                    digits = 1
                ) => {
                    const availableNumber = Number(available);
                    const requiredNumber = Number(required);
                    if (
                        !Number.isFinite(availableNumber) ||
                        !Number.isFinite(requiredNumber) ||
                        operator === '—'
                    ) {
                        return `${number(available, digits)} / ${minimum(required, digits)} —`;
                    }
                    const passed =
                        operator === '<'
                            ? availableNumber < requiredNumber
                            : operator === '>'
                              ? availableNumber > requiredNumber
                              : availableNumber >= requiredNumber;
                    return `${number(available, digits)} / ${operator}${minimum(required, digits)} ${
                        passed ? '✅' : '❌'
                    }`;
                };
                const isAvailable = (value: unknown) =>
                    value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
                const hasUnavailableIndicator =
                    !isAvailable(values.availableAdx) ||
                    !isAvailable(values.availableRsi) ||
                    !isAvailable(values.availableMacd);
                const status =
                    hasUnavailableIndicator
                        ? '⏳ DATA UNAVAILABLE · '
                        : values.conditionsPassed === true
                          ? '✅ ALL CONDITIONS MET · '
                          : values.conditionsPassed === false
                            ? '❌ CONDITIONS NOT MET · '
                            : '';
                return (
                    status +
                    `Confidence ${number(values.availableConfidence)}% / ` +
                    `${
                        values.minimumConfidence === null || values.minimumConfidence === undefined
                            ? 'not required'
                            : `${minimum(values.minimumConfidence, 0)}% ${Number(values.availableConfidence) >= Number(values.minimumConfidence) ? '✅' : '❌'}`
                    } · ` +
                    `ADX ${result(values.availableAdx, values.minimumAdx, '>=')} · ` +
                    `RSI ${result(values.availableRsi, values.minimumRsi, values.rsiOperator || directionalOperator)} · ` +
                    `MACD ${result(values.availableMacd, values.minimumMacd, values.macdOperator || directionalOperator, 3)}`
                );
            };
        const reasonLabel = (reason?: string) =>
            ({
                market_closed: 'closed',
                insufficient_history: 'not enough ticks',
                history_request_failed: 'history unavailable',
                history_refresh_failed: 'refresh unavailable · cached values shown',
                recently_rejected: 'switching to another market',
                confidence_below_threshold: 'confidence below threshold',
                indicator_confirmation_failed: 'ADX/RSI/MACD failed',
                live_conditions_failed: 'fresh confirmation failed',
                proposals_not_ready: 'proposal refresh timed out',
            })[reason || ''] || reason || 'not specified';

        if (event.event === 'checking') {
            journal.updateVolatilityScanMessage(
                `[Volatility Scan] Status · Checking market ${event.marketIndex ?? 0}/${event.marketTotal ?? 0} · ` +
                    `${event.label || event.market || 'next market'}`
            );
            return;
        }

        if (event.event === 'market') {
            const signal = String(event.signal || 'WAIT').toUpperCase();
            const recommendation =
                event.diagnostic === true
                    ? event.qualifies === true
                        ? '✅ QUALIFIED · DIAGNOSTIC ONLY'
                        : '⏭️ SKIP · DIAGNOSTIC'
                    : event.candidate === true && event.qualifies === true
                      ? '✅ QUALIFIED · CANDIDATE'
                      : event.qualifies === true
                        ? '✅ QUALIFIED'
                        : '⏭️ SKIP';
            journal.pushMessage(
                `[Volatility Scan] Market ${event.marketIndex ?? 0}/${event.marketTotal ?? 0} · ` +
                    `${event.label || event.market || 'market'} · ${recommendation} · ` +
                    `${conditionSummary({
                        signal,
                        availableConfidence: event.confidence,
                        minimumConfidence: null,
                        availableAdx: event.adx,
                        minimumAdx: event.minimumAdx,
                        availableRsi: event.rsi,
                        minimumRsi: event.minimumRsi ?? 50,
                        rsiOperator: event.rsiOperator,
                        availableMacd: event.macd,
                        minimumMacd: event.minimumMacd ?? 0,
                        macdOperator: event.macdOperator,
                        conditionsPassed: event.conditionsPassed ?? event.qualifies,
                    })} · ${reasonLabel(event.reason)}`,
                MessageTypes.NOTIFY,
                'journal__text'
            );
            return;
        }

        if (event.event === 'error') {
            journal.updateVolatilityScanMessage(
                `[Volatility Scan] History error · ${event.label || event.market || 'market'} · ` +
                    `${event.errorCode || 'UNKNOWN'} · ${event.errorMessage || 'request failed'}`
            );
            return;
        }

        if (event.event === 'rejected') {
            journal.updateVolatilityScanMessage(
                `[Volatility Scan] Status · Rejected ${event.label || event.market || 'selected market'} · ` +
                    `${conditionSummary(event)} · ${reasonLabel(event.reason)} · rescanning for another market`,
            );
            return;
        }

        if (event.event === 'blocked') {
            journal.pushMessage(
                `[Volatility Scan] Entry blocked · ${event.market || 'selected market'} · ` +
                    `${event.contractType || event.signal || 'contract'} · ${conditionSummary(event)} · ` +
                    `${reasonLabel(event.reason)}`,
                MessageTypes.NOTIFY,
                'journal__text'
            );
            return;
        }

        if (event.event === 'purchase') {
            journal.pushMessage(
                `[Volatility Scan] Entry order submitted · ${event.market || 'selected market'} · ` +
                    `${event.contractType || 'contract'} · contract ${event.contractId || 'N/A'} · ` +
                    `stake ${number(event.buyPrice, 2)} · ${conditionSummary(event)}`,
                MessageTypes.NOTIFY,
                'journal__text'
            );
            return;
        }

        if (event.event === 'entry') {
            journal.pushMessage(
                `[Volatility Scan] Entry confirmed · ${event.market || 'selected market'} · ` +
                    `${event.contractType || 'contract'} at tick ${event.entryTick ?? 'N/A'} · ` +
                    `contract ${event.contractId || 'N/A'} · ${conditionSummary(event)}`,
                MessageTypes.NOTIFY,
                'journal__text'
            );
            return;
        }

        if (event.event === 'settlement') {
            const continuationMessage = event.continuesOnSelectedMarket
                ? `next contract will re-arm on ${event.selectedMarket || 'the selected market'}`
                : 'selection released · next scan will begin';
            journal.pushMessage(
                `[Volatility Scan] Settlement ${event.market || 'selected market'} · ` +
                    `${event.outcome || 'result'} · profit ${number(event.profit, 2)} · ${continuationMessage}`,
                MessageTypes.NOTIFY,
                'journal__text'
            );
            return;
        }

        const selected = event.selected;
        const selectedText = selected
            ? `Selected ${selected.label || selected.symbol} (${selected.symbol}) · ${selected.signal} · ` +
              `${selected.indicatorPassCount ?? 'N/A'}/3 indicators passed · ` +
              `${conditionSummary({
                  signal: selected.signal,
                  availableConfidence: selected.confidence,
                  minimumConfidence: selected.minimumConfidence ?? event.minimumConfidence,
                  availableAdx: selected.adx,
                  minimumAdx: selected.minimumAdx ?? event.minimumAdx,
                  availableRsi: selected.rsi,
                  minimumRsi: selected.minimumRsi ?? 50,
                  rsiOperator: selected.rsiOperator,
                  availableMacd: selected.macd,
                  minimumMacd: selected.minimumMacd ?? 0,
                  macdOperator: selected.macdOperator,
                  conditionsPassed: selected.conditionsPassed ?? true,
              })} · strongest qualified signal · executing after fresh confirmation`
            : `No market met the ${number(event.minimumConfidence, 0)}% confidence and indicator gates`;
        journal.updateVolatilityScanMessage(
            `[Volatility Scan] Status · Finished ${event.marketCount ?? 0} markets · ` +
                `${event.qualifiedCount ?? 0} qualified · window ${event.windowSize ?? 0} ticks · ` +
                selectedText
        );
    };

    onAdaptiveMomentumJournalLog = (event: {
        event?: string;
        market?: string;
        tickCount?: number;
        requiredTicks?: number;
        warmup?: number;
        shortWindow?: number;
        longWindow?: number;
        confidence?: number;
        signalConfidence?: number;
        shortRisePercentage?: number;
        shortFallPercentage?: number;
        longRisePercentage?: number;
        longFallPercentage?: number;
        signal?: string;
        reason?: string;
        contractId?: string | number;
        contractType?: string;
        entryTick?: number | string;
        entryTickTime?: number | string;
        buyPrice?: number;
        outcome?: string;
        profit?: number;
        currency?: string;
        totalProfit?: number;
        totalWins?: number;
        totalLosses?: number;
    }) => {
        const journal = this.root_store.journal;
        const number = (value: unknown, digits = 1) =>
            Number.isFinite(Number(value)) ? Number(value).toFixed(digits) : '0';
        const reasonLabel = (reason?: string) =>
            ({
                insufficient_history: 'not enough tick history',
                confidence_below_threshold: 'confidence below threshold',
                long_direction_conflict: 'short and long direction disagree',
                confidence_confirmed: 'confidence and trend confirmed',
                take_profit: 'take-profit reached',
                stop_loss: 'stop-loss reached',
                session_risk_limit: 'session risk limit reached',
            })[reason || ''] || reason || 'not specified';
        const market = event.market || 'N/A';

        switch (event.event) {
            case 'analysis': {
                journal.updateAdaptiveAnalysisMessage(
                    `[Adaptive Momentum] Analysis · ${market} · ` +
                        `Ticks ${event.tickCount ?? 0}/${event.requiredTicks ?? 0} ` +
                        `(warm-up ${event.warmup ?? 0}) · ` +
                        `Short ${number(event.shortRisePercentage)}% rise / ${number(event.shortFallPercentage)}% fall ` +
                        `(${event.shortWindow ?? 0}) · ` +
                        `Long ${number(event.longRisePercentage)}% rise / ${number(event.longFallPercentage)}% fall ` +
                        `(${event.longWindow ?? 0}) · ` +
                        `Confidence ${number(event.signalConfidence)}% / threshold ${number(event.confidence)}% · ` +
                        `Signal ${event.signal || 'WAIT'}`
                );
                break;
            }
            case 'decision':
                journal.pushMessage(
                    `[Adaptive Momentum] Signal decision · ${event.market || 'N/A'} · ` +
                        `${event.signal || 'WAIT'} · ${reasonLabel(event.reason)} · ` +
                        `confidence ${number(event.signalConfidence)}% / threshold ${number(event.confidence)}%`,
                    MessageTypes.NOTIFY,
                    'journal__text'
                );
                break;
            case 'skip':
                journal.pushMessage(
                    `[Adaptive Momentum] Entry skipped · ${market} · ${reasonLabel(event.reason)} · ` +
                        `confidence ${number(event.signalConfidence)}% / threshold ${number(event.confidence)}%`,
                    MessageTypes.NOTIFY,
                    'journal__text'
                );
                break;
            case 'entry':
                journal.pushMessage(
                    `[Adaptive Momentum] Entry confirmed · ${market} · ${event.contractType || 'contract'} ` +
                        `at tick ${event.entryTick ?? 'N/A'} · contract ${event.contractId || 'N/A'} · ` +
                        `stake ${number(event.buyPrice, 2)}`,
                    MessageTypes.NOTIFY,
                    'journal__text'
                );
                break;
            case 'settlement':
                journal.pushMessage(
                    `[Adaptive Momentum] Settlement · ${market} · ${event.outcome || 'RESULT'} · ` +
                        `profit ${number(event.profit, 2)} ${event.currency || ''} · ` +
                        `session ${number(event.totalProfit, 2)} ${event.currency || ''} · ` +
                        `wins ${event.totalWins ?? 0}, losses ${event.totalLosses ?? 0} · ` +
                        `contract ${event.contractId || 'N/A'}`,
                    MessageTypes.NOTIFY,
                    'journal__text'
                );
                break;
            case 'risk_stop':
                journal.pushMessage(
                    `[Adaptive Momentum] Session stopped · ${market} · ${reasonLabel(event.reason)} · ` +
                        `session profit ${number(event.totalProfit, 2)}`,
                    MessageTypes.NOTIFY,
                    'journal__text'
                );
                break;
            default:
                break;
        }
    };

    clearLastDigitsAnalysis = () => {
        this.last_digits_analysis = null;
        this.parity_analysis = null;
    };

    onMount = () => {
        const { journal } = this.root_store;

        // Create a generic handler for ui.log.error that can extract error codes and use getLocalizedErrorMessage
        const handleUiLogError = (errorMessage: string) => {
            // Check if this is a stake/payout error message first
            if (
                typeof errorMessage === 'string' &&
                errorMessage.includes('Minimum stake') &&
                errorMessage.includes('maximum payout')
            ) {
                const { getLocalizedErrorMessage } = require('@/constants/backend-error-messages');

                // Extract parameter values from the message
                const stakeMatch = errorMessage.match(/Minimum stake of ([\d.]+)/);
                const payoutMatch = errorMessage.match(/maximum payout of ([\d.]+)/);
                const currentMatch = errorMessage.match(/Current (?:payout|stake) is ([\d.]+)/);

                if (stakeMatch && payoutMatch && currentMatch) {
                    const details = {
                        param1: stakeMatch[1],
                        param2: payoutMatch[1],
                        param3: currentMatch[1],
                    };

                    // Determine which error code to use based on the message content
                    let errorCode = 'InvalidtoBuy'; // default
                    if (errorMessage.includes('Current payout')) {
                        errorCode = errorMessage.includes('stake') ? 'StakeLimits' : 'PayoutLimits';
                    } else if (errorMessage.includes('Current stake')) {
                        errorCode = 'StakeLimits';
                    }

                    const processedMessage = getLocalizedErrorMessage(errorCode, details);
                    this.showErrorMessage(processedMessage);
                    return;
                }
            }

            // If errorMessage is a string with placeholder patterns, try to extract the error code
            if (typeof errorMessage === 'string' && errorMessage.includes('[_')) {
                const {
                    getLocalizedErrorMessage,
                    getBackendErrorMessages,
                } = require('@/constants/backend-error-messages');
                const errorMessages = getBackendErrorMessages();

                // Find the error code by matching the message pattern
                let matchedErrorCode: string | null = null;

                // Convert placeholders from [_1], [_2] format to {{param1}}, {{param2}} format for comparison
                const normalizedMessage = errorMessage.replace(/\[_(\d+)\]/g, '{{param$1}}');
                // Search through all error codes to find a match
                for (const [errorCode, errorTemplate] of Object.entries(errorMessages)) {
                    // errorTemplate is a string (the localized template)
                    if (typeof errorTemplate === 'string' && errorTemplate === normalizedMessage) {
                        matchedErrorCode = errorCode;
                        break;
                    }
                }

                if (matchedErrorCode) {
                    // Use the localized message for this error code
                    const localizedMessage = getLocalizedErrorMessage(matchedErrorCode);
                    this.showErrorMessage(localizedMessage);
                    return;
                }
            }

            // Default behavior for other errors or when we can't find a match
            this.showErrorMessage(errorMessage);
        };

        observer.register('ui.log.error', handleUiLogError);
        observer.register('ui.log.notify', journal.onNotify);
        observer.register('ui.log.success', journal.onLogSuccess);
        observer.register('bot.analysis.condition', this.onLastDigitsAnalysis);
        observer.register('bot.analysis.rise_fall_tick', this.onRiseFallTickAnalysis);
        observer.register('bot.analysis.even_odd_beast', this.onEvenOddBeastAnalysis);
        observer.register('bot.analysis.smart_over2', this.onSmartOver2Analysis);
        observer.register('bot.smart_over2.recovery', this.onSmartOver2RecoveryEvent);
        observer.register('bot.analysis.parity', this.onParityAnalysis);
        observer.register('bot.purchase.mapping', this.onPurchaseMapping);
        observer.register('bot.adaptive_momentum.log', this.onAdaptiveMomentumJournalLog);
        observer.register('bot.analysis.reanalysis', this.onBinaryMatrixReanalysis);
        observer.register('bot.volatility.scan', this.onVolatilityScan);
        observer.register('client.invalid_token', this.handleInvalidToken);
    };

    onUnmount = () => {
        const { journal, summary_card, transactions } = this.root_store;

        if (!this.is_running) {
            this.unregisterBotListeners();
            this.disposeReactionsFn();
            journal.disposeReactionsFn();
            summary_card.disposeReactionsFn();
            transactions.disposeReactionsFn();
        }

        observer.unregisterAll('ui.log.error');
        observer.unregisterAll('ui.log.notify');
        observer.unregisterAll('ui.log.success');
        observer.unregister('bot.analysis.condition', this.onLastDigitsAnalysis);
        observer.unregister('bot.analysis.rise_fall_tick', this.onRiseFallTickAnalysis);
        observer.unregister('bot.analysis.even_odd_beast', this.onEvenOddBeastAnalysis);
        observer.unregister('bot.analysis.smart_over2', this.onSmartOver2Analysis);
        observer.unregister('bot.smart_over2.recovery', this.onSmartOver2RecoveryEvent);
        observer.unregister('bot.analysis.parity', this.onParityAnalysis);
        observer.unregister('bot.purchase.mapping', this.onPurchaseMapping);
        observer.unregister('bot.adaptive_momentum.log', this.onAdaptiveMomentumJournalLog);
        observer.unregister('bot.analysis.reanalysis', this.onBinaryMatrixReanalysis);
        observer.unregister('bot.volatility.scan', this.onVolatilityScan);
        observer.unregisterAll('client.invalid_token');
    };

    handleInvalidToken = async () => {
        this.setActiveTabIndex(run_panel.SUMMARY);
    };

    preloadAudio = () => {
        const strategy_sounds = this.dbot.getStrategySounds() as string[];

        strategy_sounds.forEach((sound: string) => {
            const audioElement = document.getElementById(sound) as HTMLAudioElement | null;
            if (!audioElement) return;
            audioElement.muted = true;
            audioElement.play().catch(() => {
                // suppressing abort error, thrown on immediate .pause()
            });
            audioElement.pause();
            audioElement.muted = false;
        });
    };
}
