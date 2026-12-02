import React, { useEffect, useMemo, useState } from 'react';
import { DERIV_VOLATILITIES, type DerivVolatility } from '@/utils/deriv-volatilities';
import { useApiBase } from '@/hooks/useApiBase';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import {
    calculateTrendStrengthIndexSeries,
    formatCandleCountdown,
    MATCHES_CANDLE_SECONDS,
    MATCHES_HISTORY_COUNT,
    MATCHES_MACD_SIGNAL_PERIOD,
    MATCHES_MACD_SLOW_PERIOD,
    MATCHES_MACD_FAST_PERIOD,
    MATCHES_TSI_PERIOD,
    mergeCandle,
    normalizeCandle,
    secondsUntilCandleClose,
    type Candle,
} from './matches-signal-strategy';
import { subscribeToMatchesCandleFeed, type MatchesCandleApi } from './matches-candle-feed';
import { subscribeToAnalysisFeed, type AnalysisApiClient } from '@/pages/ai-analysis-tool/ai-analysis-feed';
import {
    evaluateOverUnderIndicatorStatusesAtEpoch,
    type OverUnderIndicatorStatus,
} from '@/utils/over-under-indicator-strategy';
import {
    calculateOverUnderRecentHitRate,
    getOverUnderLastDigit,
    OVER_UNDER_CONFIDENCE_TICK_WINDOW,
} from './over-under-confidence';
import './over-under-signal-board.scss';

const LIVE_TICK_MAX_AGE_MS = 2_500;

type FeedStatus = 'connecting' | 'warming' | 'live' | 'reconnecting' | 'error';

interface MarketFeed {
    candles: Candle[];
    tsiSamples: number[];
    recentDigits: number[];
    feedStatus: FeedStatus;
    serverEpoch: number | null;
    lastTickAt: number | null;
    lastDigitTickAt: number | null;
    error?: string;
}

interface OverUnderSignalBoardProps {
    active: boolean;
    onToggle: () => void;
    maintenanceActive: boolean;
    onSelectSignal?: (selection: OverUnderSignalSelection) => void;
}

export interface OverUnderSignalSelection {
    symbol: DerivVolatility;
    setup: OverUnderIndicatorStatus;
}

export const canEnterOverUnderSignal = (setup: OverUnderIndicatorStatus): boolean =>
    setup.setupReady && setup.feedFresh;

const makeInitialFeeds = (): Record<string, MarketFeed> => Object.fromEntries(
    DERIV_VOLATILITIES.map(symbol => [symbol.code, {
        candles: [],
        tsiSamples: [],
        recentDigits: [],
        feedStatus: 'connecting' as FeedStatus,
        serverEpoch: null,
        lastTickAt: null,
        lastDigitTickAt: null,
    }]),
);

const updateFeed = (
    current: Record<string, MarketFeed>,
    code: string,
    update: (feed: MarketFeed) => MarketFeed,
): Record<string, MarketFeed> => {
    const feed = current[code];
    return feed ? { ...current, [code]: update(feed) } : current;
};

function MiniCandleChart({ candles, label }: { candles: Candle[]; label: string }) {
    const visible = candles.slice(-36);
    if (!visible.length) {
        return <div className='ou-board__chart ou-board__chart--empty'>Waiting for one-minute candle history…</div>;
    }

    const width = 320;
    const height = 104;
    const top = 8;
    const bottom = 91;
    const prices = visible.flatMap(candle => [candle.high, candle.low]);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const range = max - min || Math.max(Math.abs(max) * 0.0001, 1);
    const step = width / visible.length;
    const bodyWidth = Math.max(2, Math.min(7, step * 0.58));
    const y = (price: number) => bottom - ((price - min) / range) * (bottom - top);

    return (
        <svg className='ou-board__chart' viewBox={`0 0 ${width} ${height}`} role='img' aria-label={`${label} one-minute candles`}>
            <line x1='0' x2={width} y1={bottom + 4} y2={bottom + 4} className='ou-board__chart-divider' />
            {visible.map((candle, index) => {
                const center = (index + 0.5) * step;
                const open = y(candle.open);
                const close = y(candle.close);
                const up = candle.close >= candle.open;
                return (
                    <g key={`${candle.time}-${index}`} className={up ? 'ou-board__candle--up' : 'ou-board__candle--down'}>
                        <line x1={center} x2={center} y1={y(candle.high)} y2={y(candle.low)} className='ou-board__wick' />
                        <rect
                            x={center - bodyWidth / 2}
                            y={Math.min(open, close)}
                            width={bodyWidth}
                            height={Math.max(1, Math.abs(close - open))}
                            className='ou-board__body'
                        />
                    </g>
                );
            })}
            <text x='4' y='101' className='ou-board__chart-label'>1-minute candles · latest 36</text>
        </svg>
    );
}

export function OverUnderSignalBoard({
    active,
    onToggle,
    maintenanceActive,
    onSelectSignal,
}: OverUnderSignalBoardProps) {
    const [feeds, setFeeds] = useState<Record<string, MarketFeed>>(makeInitialFeeds);
    const [clockNow, setClockNow] = useState(Date.now());
    const { connectionStatus } = useApiBase();
    const api = api_base.api as unknown as MatchesCandleApi | null;
    const tickApi = api_base.api as unknown as AnalysisApiClient | null;

    useEffect(() => {
        if (!active || maintenanceActive || connectionStatus !== 'opened' || !api) {
            const status: FeedStatus = maintenanceActive
                ? 'error'
                : connectionStatus === 'closed' ? 'reconnecting' : 'connecting';
            setFeeds(previous => Object.fromEntries(
                DERIV_VOLATILITIES.map(symbol => [symbol.code, {
                    ...previous[symbol.code],
                    feedStatus: status,
                    tsiSamples: [],
                    serverEpoch: null,
                    lastTickAt: null,
                    error: maintenanceActive ? 'Deriv market data is under maintenance.' : undefined,
                }]),
            ));
            return;
        }

        setFeeds(previous => Object.fromEntries(
            DERIV_VOLATILITIES.map(symbol => [symbol.code, {
                ...previous[symbol.code],
                feedStatus: 'connecting' as FeedStatus,
                serverEpoch: null,
                lastTickAt: null,
                error: undefined,
            }]),
        ));

        return subscribeToMatchesCandleFeed({
            api,
            symbols: DERIV_VOLATILITIES,
            onHistory: (code, rawCandles) => {
                const candles = rawCandles
                    .map(item => normalizeCandle(item))
                    .filter((item): item is Candle => item !== null)
                    .sort((a, b) => a.time - b.time)
                    .slice(-MATCHES_HISTORY_COUNT);
                setFeeds(previous => updateFeed(previous, code, feed => ({
                    ...feed,
                    candles,
                    tsiSamples: [],
                    feedStatus: candles.length ? 'warming' : 'error',
                    error: candles.length ? undefined : 'No one-minute candles were returned.',
                })));
            },
            onCandle: (code, rawOhlc, serverTime) => {
                const candle = normalizeCandle(rawOhlc);
                const epoch = Number(rawOhlc.epoch ?? serverTime);
                if (!candle || !Number.isFinite(epoch)) return;
                setFeeds(previous => updateFeed(previous, code, feed => {
                    const candles = mergeCandle(feed.candles, candle);
                    const currentTsi = calculateTrendStrengthIndexSeries(candles).slice(-1)[0] ?? null;
                    return {
                        ...feed,
                        candles,
                        tsiSamples: currentTsi === null
                            ? feed.tsiSamples
                            : [...feed.tsiSamples, currentTsi].slice(-3),
                        feedStatus: 'live',
                        serverEpoch: epoch,
                        lastTickAt: Date.now(),
                        error: undefined,
                    };
                }));
            },
            onStatus: (code, status, message) => {
                setFeeds(previous => updateFeed(previous, code, feed => ({
                    ...feed,
                    feedStatus: status,
                    error: message,
                    tsiSamples: status === 'reconnecting' ? [] : feed.tsiSamples,
                    lastTickAt: status === 'reconnecting' ? null : feed.lastTickAt,
                })));
            },
        });
    }, [active, api, connectionStatus, maintenanceActive]);

    useEffect(() => {
        setFeeds(previous => Object.fromEntries(
            DERIV_VOLATILITIES.map(symbol => [symbol.code, {
                ...previous[symbol.code],
                recentDigits: [],
                lastDigitTickAt: null,
            }]),
        ));

        if (!active || maintenanceActive || connectionStatus !== 'opened' || !tickApi) return;

        const startTimers = new Set<ReturnType<typeof setTimeout>>();
        const stopFeeds = new Set<() => void>();

        DERIV_VOLATILITIES.forEach((symbol, index) => {
            const timer = setTimeout(() => {
                startTimers.delete(timer);
                let pipSize: number | undefined;
                const stop = subscribeToAnalysisFeed({
                    api: tickApi,
                    symbol: symbol.code,
                    count: OVER_UNDER_CONFIDENCE_TICK_WINDOW,
                    onHistory: (prices, historyPipSize) => {
                        pipSize = historyPipSize;
                        const recentDigits = prices
                            .map(price => getOverUnderLastDigit(price, historyPipSize))
                            .filter((digit): digit is number => digit !== null)
                            .slice(-OVER_UNDER_CONFIDENCE_TICK_WINDOW);
                        setFeeds(previous => updateFeed(previous, symbol.code, feed => ({
                            ...feed,
                            recentDigits,
                            lastDigitTickAt: null,
                        })));
                    },
                    onTick: (price, livePipSize) => {
                        const currentPipSize = livePipSize ?? pipSize;
                        if (currentPipSize === undefined) return;
                        pipSize = currentPipSize;
                        const digit = getOverUnderLastDigit(price, currentPipSize);
                        if (digit === null) return;
                        setFeeds(previous => updateFeed(previous, symbol.code, feed => ({
                            ...feed,
                            recentDigits: [...feed.recentDigits, digit].slice(-OVER_UNDER_CONFIDENCE_TICK_WINDOW),
                            lastDigitTickAt: Date.now(),
                        })));
                    },
                    onStatus: status => {
                        if (status !== 'error') return;
                        setFeeds(previous => updateFeed(previous, symbol.code, feed => ({
                            ...feed,
                            recentDigits: [],
                            lastDigitTickAt: null,
                        })));
                    },
                });
                stopFeeds.add(stop);
            }, index * 80);
            startTimers.add(timer);
        });

        return () => {
            startTimers.forEach(clearTimeout);
            stopFeeds.forEach(stop => stop());
        };
    }, [active, connectionStatus, maintenanceActive, tickApi]);

    useEffect(() => {
        if (!active) return;
        const timer = setInterval(() => setClockNow(Date.now()), 250);
        return () => clearInterval(timer);
    }, [active]);

    const cards = useMemo(() => DERIV_VOLATILITIES.map(symbol => {
        const feed = feeds[symbol.code];
        const feedFresh = active && feed.feedStatus === 'live' &&
            feed.lastTickAt !== null && clockNow - feed.lastTickAt <= LIVE_TICK_MAX_AGE_MS;
        const serverNow = feed.serverEpoch !== null && feed.lastTickAt !== null
            ? feed.serverEpoch + Math.max(0, (clockNow - feed.lastTickAt) / 1000)
            : null;
        const lastCandle = feed.candles[feed.candles.length - 1] ?? null;
        const secondsToClose = lastCandle && serverNow !== null
            ? secondsUntilCandleClose(lastCandle.time, serverNow)
            : null;
        const setups = evaluateOverUnderIndicatorStatusesAtEpoch({
            candles: feed.candles,
            tsiSamples: feed.tsiSamples,
            brokerEpoch: serverNow,
            feedFresh,
        });

        return { symbol, feed, feedFresh, lastCandle, secondsToClose, setups };
    }), [active, clockNow, feeds]);
    const qualifiedCards = cards
        .map(card => ({
            ...card,
            qualifiedSetups: card.setups.filter(setup => canEnterOverUnderSignal(setup)),
        }))
        .filter(card => card.qualifiedSetups.length > 0);

    const liveCount = cards.filter(card => card.feedFresh).length;
    const connectionLabel = maintenanceActive
        ? 'Market data is under maintenance'
        : !active
            ? 'Scanner paused'
            : liveCount === cards.length
                ? `Live on all ${liveCount} markets`
                : liveCount > 0
                    ? `Live on ${liveCount} of ${cards.length} markets`
                    : connectionStatus === 'closed'
                        ? 'Reconnecting to the site Deriv connection'
                        : 'Waiting for one-minute candle updates';

    return (
        <section className='ou-board' aria-label='Over and Under live signals'>
            <div className='ou-board__heading'>
                <div>
                    <h2>Over / Under Signals</h2>
                    <p>MACD for Over 4/5 · Trend Strength Index 14 for Under 6/5</p>
                </div>
                <div className='ou-board__heading-actions'>
                    <span className='ou-board__interval'>1-MINUTE CANDLES</span>
                    <button
                        type='button'
                        className={`ou-board__toggle${active ? ' ou-board__toggle--active' : ''}`}
                        onClick={onToggle}
                        disabled={maintenanceActive}
                    >
                        {active ? 'Pause' : 'Resume'}
                    </button>
                </div>
            </div>
            <div className={`ou-board__connection${liveCount === cards.length && active ? ' ou-board__connection--live' : ''}`} role='status' aria-live='polite' data-testid='status-market-feed'>
                <span className='ou-board__connection-dot' />
                <span data-testid='text-market-feed-status'>{connectionLabel}</span>
                <span className='ou-board__connection-count' data-testid='text-live-market-count'>{liveCount}/{cards.length} live</span>
            </div>
            <p className='ou-board__rule'>
                Signals use the same indicator filters as Matches. Over 4/5 require MACD 12/26/9 descending from above
                with a contracting positive histogram; Under 6/5 require Trend Strength Index 14 at 0.8–0.9, three flat updates, and a green
                candle. The Enter Now button stays available whenever an indicator setup and fresh feed are ready.
                Only setups with every indicator check and fresh live data are shown. 00:02 is a timing reference only;
                confidence is the observed hit rate over the latest 60 ticks, not a guaranteed probability or profit.
            </p>
            <div className='ou-board__grid'>
                {qualifiedCards.map(({ symbol, feed, feedFresh, secondsToClose, qualifiedSetups }) => {
                    const status = !active ? 'Paused' :
                        maintenanceActive ? 'Unavailable' :
                            feedFresh ? 'Live' :
                                feed.feedStatus === 'error' ? 'Unavailable' :
                                    feed.feedStatus === 'reconnecting' ? 'Reconnecting' :
                                        feed.candles.length ? 'Waiting for live tick' : 'Loading candles';
                    return (
                        <article className='ou-board__market' key={symbol.code} data-testid={`card-market-${symbol.code}`}>
                            <header className='ou-board__market-header'>
                                <div>
                                    <strong>{symbol.short}</strong>
                                    <span>{symbol.label}</span>
                                </div>
                                    <span className={`ou-board__status ou-board__status--${status.toLowerCase().replace(/\s+/g, '-')}`} data-testid={`status-market-${symbol.code}`}>
                                    {status}
                                </span>
                            </header>

                            <MiniCandleChart candles={feed.candles} label={symbol.label} />

                            <div className='ou-board__timing'>
                                <span data-testid={`text-candle-countdown-${symbol.code}`}>
                                    {secondsToClose !== null
                                        ? `${formatCandleCountdown(secondsToClose)} to candle close`
                                        : 'Waiting for candle clock'}
                                </span>
                                <strong className={secondsToClose !== null && secondsToClose <= 2 ? 'ou-board__timing--entry' : ''} data-testid={`status-entry-timing-${symbol.code}`}>
                                    {secondsToClose !== null && secondsToClose <= 2 ? '00:02 TIMING REFERENCE' : 'Timing reference: 00:02'}
                                </strong>
                            </div>

                            <div className='ou-board__options'>
                                {qualifiedSetups.map((setup: OverUnderIndicatorStatus) => {
                                    const label = `${setup.side} ${setup.barrier}`;
                                    const signalConditions = setup.conditions.filter(condition =>
                                        condition.key !== 'entry-window' && condition.key !== 'fresh-feed'
                                    );
                                    return (
                                        <div
                                            className={`ou-board__option${setup.setupReady ? ' ou-board__option--selected' : ''}`}
                                            key={setup.mode}
                                            data-testid={`data-signal-option-${symbol.code}-${setup.side.toLowerCase()}-${setup.barrier}`}
                                        >
                                            <div className='ou-board__option-heading'>
                                                <strong>{label}</strong>
                                                {(() => {
                                                    const tickFeedFresh = feed.lastDigitTickAt !== null &&
                                                        clockNow - feed.lastDigitTickAt <= LIVE_TICK_MAX_AGE_MS;
                                                    const confidence = tickFeedFresh
                                                        ? calculateOverUnderRecentHitRate(feed.recentDigits, setup.side, setup.barrier)
                                                        : null;
                                                    return (
                                                        <span
                                                            className='ou-board__confidence'
                                                            title='Observed hit rate across the latest 60 ticks; historical context, not a guaranteed probability.'
                                                            data-testid={`text-signal-confidence-${symbol.code}-${setup.mode.toLowerCase()}`}
                                                        >
                                                            <span>Signal confidence</span>
                                                            <strong>{confidence === null ? 'Collecting' : `${confidence}%`}</strong>
                                                            <small>{confidence === null
                                                                ? `${feed.recentDigits.length}/${OVER_UNDER_CONFIDENCE_TICK_WINDOW} recent ticks · waiting for live data`
                                                                : 'Observed hit rate · last 60 ticks'}</small>
                                                        </span>
                                                    );
                                                })()}
                                            </div>
                                            <span>{setup.indicator === 'MACD'
                                                ? `${MATCHES_MACD_FAST_PERIOD}/${MATCHES_MACD_SLOW_PERIOD}/${MATCHES_MACD_SIGNAL_PERIOD}`
                                                : `Trend Strength Index ${MATCHES_TSI_PERIOD} · one line`}</span>
                                            <small>{setup.indicatorValue === null
                                                ? 'Warming up indicator history'
                                                : `${setup.indicator === 'MACD' ? 'MACD' : 'Trend Strength Index'} ${setup.indicatorValue.toFixed(setup.indicator === 'MACD' ? 5 : 3)}`}</small>
                                            <div className='ou-board__conditions'>
                                                {setup.conditions.filter(condition => condition.key !== 'entry-window').map(condition => (
                                                    <span
                                                        key={condition.key}
                                                        className={condition.met ? 'ou-board__condition ou-board__condition--met' : 'ou-board__condition'}
                                                    >
                                                        <i aria-hidden='true'>{condition.met ? '✓' : '·'}</i>
                                                        {condition.label}
                                                    </span>
                                                ))}
                                            </div>
                                            <em className='ou-board__quality--strong'>
                                                STRONG SETUP · ALL {signalConditions.length}/{signalConditions.length} CHECKS PASS
                                            </em>
                                            {canEnterOverUnderSignal(setup) && onSelectSignal && (
                                                <button
                                                    type='button'
                                                    className='ou-board__save-signal'
                                                    data-testid={`button-configure-secret-weapon-${symbol.code}-${setup.mode.toLowerCase()}`}
                                                    title='Choose when to enter; #21 starts after you confirm your risk settings'
                                                    onClick={() => onSelectSignal({ symbol, setup })}
                                                >
                                                    Enter Now · {label}
                                                </button>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>

                            <p className='ou-board__waiting' data-testid={`text-signal-status-${symbol.code}`} aria-live='polite'>
                                {!active
                                    ? 'Scanner paused.'
                                    : maintenanceActive
                                        ? feed.error ?? 'Deriv market data is under maintenance.'
                                        : !feedFresh
                                            ? feed.error ?? 'Waiting for a fresh broker tick.'
                                            : secondsToClose === null
                                                ? 'Waiting for the broker candle clock.'
                                                : `Indicators are evaluated from live one-minute candles. ${secondsToClose} seconds remain.`}
                            </p>
                        </article>
                    );
                })}
                {qualifiedCards.length === 0 && (
                    <p className='ou-board__waiting' role='status'>
                        {active ? 'No qualified setups right now. Incomplete setups are hidden.' : 'Scanner paused. Resume to look for qualified setups.'}
                    </p>
                )}
            </div>
        </section>
    );
}
