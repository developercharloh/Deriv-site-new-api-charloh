import React, { useEffect, useMemo, useState } from 'react';
import { DERIV_CONTINUOUS_VOLATILITIES } from '@/utils/deriv-volatilities';
import {
    analyzeEvenOddStrategy2Candles,
    hasStrongEvenOddStrategy2Signal,
    type EvenOddStrategy2Analysis,
} from '@/utils/even-odd-strategy-2';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { useApiBase } from '@/hooks/useApiBase';
import {
    MATCHES_CANDLE_SECONDS,
    MATCHES_HISTORY_COUNT,
    mergeCandle,
    normalizeCandle,
    type Candle,
} from './matches-signal-strategy';
import { subscribeToMatchesCandleFeed, type MatchesCandleApi } from './matches-candle-feed';
import {
    EVEN_ODD_SIGNAL_LOAD_GRACE_MS,
    formatCandleCloseCountdown,
    getSecondsUntilCandleClose,
    MiniCandleChart,
    type EvenOddStrategy2SignalSelection,
} from './even-odd-beast-signal-board';

const LIVE_TICK_MAX_AGE_MS = 2_500;
type FeedStatus = 'connecting' | 'warming' | 'live' | 'reconnecting' | 'error';

interface MarketFeed {
    candles: Candle[];
    pipSize: number | null;
    feedStatus: FeedStatus;
    serverEpoch: number | null;
    lastTickAt: number | null;
    error?: string;
}

interface RetainedSignal {
    selection: EvenOddStrategy2SignalSelection;
    candles: Candle[];
    qualifiedAt: number;
}

interface Props {
    active: boolean;
    onToggle: () => void;
    maintenanceActive: boolean;
    onSelectSignal: (selection: EvenOddStrategy2SignalSelection) => void;
}

const makeInitialFeeds = (): Record<string, MarketFeed> => Object.fromEntries(
    DERIV_CONTINUOUS_VOLATILITIES.map(symbol => [symbol.code, {
        candles: [],
        pipSize: null,
        feedStatus: 'connecting' as FeedStatus,
        serverEpoch: null,
        lastTickAt: null,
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

const isReady = (
    analysis: EvenOddStrategy2Analysis,
    feedFresh: boolean,
): analysis is EvenOddStrategy2Analysis & { signal: 'EVEN' | 'ODD' } =>
    feedFresh && hasStrongEvenOddStrategy2Signal(analysis);

export function EvenOddStrategy2SignalBoard({
    active,
    onToggle,
    maintenanceActive,
    onSelectSignal,
}: Props) {
    const [feeds, setFeeds] = useState<Record<string, MarketFeed>>(makeInitialFeeds);
    const [recentSignals, setRecentSignals] = useState<Record<string, RetainedSignal>>({});
    const [clockNow, setClockNow] = useState(Date.now());
    const { connectionStatus } = useApiBase();
    const api = api_base.api as unknown as MatchesCandleApi | null;

    useEffect(() => {
        if (!active || maintenanceActive || connectionStatus !== 'opened' || !api) {
            const status: FeedStatus = maintenanceActive
                ? 'error'
                : connectionStatus === 'closed' ? 'reconnecting' : 'connecting';
            setFeeds(previous => Object.fromEntries(
                DERIV_CONTINUOUS_VOLATILITIES.map(symbol => [symbol.code, {
                    ...previous[symbol.code],
                    feedStatus: status,
                    serverEpoch: null,
                    lastTickAt: null,
                    error: maintenanceActive ? 'Deriv market data is under maintenance.' : undefined,
                }]),
            ));
            return;
        }

        setFeeds(previous => Object.fromEntries(
            DERIV_CONTINUOUS_VOLATILITIES.map(symbol => [symbol.code, {
                ...previous[symbol.code],
                feedStatus: 'connecting' as FeedStatus,
                serverEpoch: null,
                lastTickAt: null,
                error: undefined,
            }]),
        ));

        return subscribeToMatchesCandleFeed({
            api,
            symbols: DERIV_CONTINUOUS_VOLATILITIES,
            onHistory: (code, rawCandles, pipSize) => {
                const candles = rawCandles
                    .map(item => normalizeCandle(item))
                    .filter((item): item is Candle => item !== null)
                    .sort((left, right) => left.time - right.time)
                    .slice(-MATCHES_HISTORY_COUNT);
                setFeeds(previous => updateFeed(previous, code, feed => ({
                    ...feed,
                    candles,
                    pipSize: pipSize ?? null,
                    feedStatus: candles.length ? 'warming' : 'error',
                    error: candles.length ? undefined : 'No one-minute candles were returned.',
                })));
            },
            onCandle: (code, rawOhlc, serverTime) => {
                const candle = normalizeCandle(rawOhlc);
                const epoch = Number(serverTime ?? rawOhlc.epoch);
                if (!candle || !Number.isFinite(epoch)) return;
                setFeeds(previous => updateFeed(previous, code, feed => ({
                    ...feed,
                    candles: mergeCandle(feed.candles, candle),
                    feedStatus: 'live',
                    serverEpoch: epoch,
                    lastTickAt: Date.now(),
                    error: undefined,
                })));
            },
            onStatus: (code, status, message) => {
                setFeeds(previous => updateFeed(previous, code, feed => ({
                    ...feed,
                    feedStatus: status,
                    error: message,
                    lastTickAt: status === 'reconnecting' ? null : feed.lastTickAt,
                })));
            },
        });
    }, [active, api, connectionStatus, maintenanceActive]);

    useEffect(() => {
        if (!active) return;
        const timer = setInterval(() => setClockNow(Date.now()), 1_000);
        return () => clearInterval(timer);
    }, [active]);

    const markets = useMemo(() => DERIV_CONTINUOUS_VOLATILITIES.map(symbol => {
        const feed = feeds[symbol.code];
        const feedFresh = active &&
            feed.feedStatus === 'live' &&
            feed.lastTickAt !== null &&
            clockNow - feed.lastTickAt <= LIVE_TICK_MAX_AGE_MS;
        const serverNow = feed.serverEpoch !== null && feed.lastTickAt !== null
            ? feed.serverEpoch + Math.max(0, (clockNow - feed.lastTickAt) / 1000)
            : null;
        const currentCandleTime = feed.candles[feed.candles.length - 1]?.time ?? 0;
        const expectedCandleTime = serverNow === null
            ? currentCandleTime
            : Math.floor(serverNow / MATCHES_CANDLE_SECONDS) * MATCHES_CANDLE_SECONDS;
        const analysis = analyzeEvenOddStrategy2Candles({
            candles: feed.candles,
            expectedCandleTime,
        });
        return {
            symbol,
            feed,
            feedFresh,
            candleCloseCountdown: getSecondsUntilCandleClose(serverNow),
            analysis,
        };
    }), [active, clockNow, feeds]);

    useEffect(() => {
        setRecentSignals(previous => {
            let next = previous;
            const mutable = () => {
                if (next === previous) next = { ...previous };
                return next;
            };

            for (const market of markets) {
                const code = market.symbol.code;
                if (!maintenanceActive && isReady(market.analysis, market.feedFresh)) {
                    mutable()[code] = {
                        selection: {
                            strategy: '2',
                            symbol: market.symbol,
                            side: market.analysis.signal,
                            analysis: market.analysis,
                        },
                        candles: market.feed.candles,
                        qualifiedAt: clockNow,
                    };
                    continue;
                }

                const retained = previous[code];
                const age = retained ? clockNow - retained.qualifiedAt : Number.POSITIVE_INFINITY;
                const sameCandle = retained?.selection.analysis.candleTime === market.analysis.candleTime;
                if (
                    retained &&
                    (!market.feedFresh || maintenanceActive || !sameCandle || age < 0 || age > EVEN_ODD_SIGNAL_LOAD_GRACE_MS)
                ) {
                    delete mutable()[code];
                }
            }

            return next;
        });
    }, [clockNow, maintenanceActive, markets]);

    const displayMarkets = useMemo(() => markets.flatMap(market => {
        if (maintenanceActive) return [];
        if (isReady(market.analysis, market.feedFresh)) {
            return [{
                ...market,
                displayAnalysis: market.analysis,
                displayCandles: market.feed.candles,
                selection: {
                    strategy: '2' as const,
                    symbol: market.symbol,
                    side: market.analysis.signal,
                    analysis: market.analysis,
                },
                isRecent: false,
                loadSecondsLeft: 0,
            }];
        }

        const retained = recentSignals[market.symbol.code];
        if (
            !retained ||
            !market.feedFresh ||
            retained.selection.analysis.candleTime !== market.analysis.candleTime ||
            clockNow - retained.qualifiedAt < 0 ||
            clockNow - retained.qualifiedAt > EVEN_ODD_SIGNAL_LOAD_GRACE_MS
        ) return [];

        return [{
            ...market,
            displayAnalysis: retained.selection.analysis,
            displayCandles: retained.candles,
            selection: retained.selection,
            isRecent: true,
            loadSecondsLeft: Math.max(
                0,
                Math.ceil((EVEN_ODD_SIGNAL_LOAD_GRACE_MS - (clockNow - retained.qualifiedAt)) / 1000),
            ),
        }];
    }), [clockNow, maintenanceActive, markets, recentSignals]);

    const liveCount = markets.filter(market => market.feedFresh).length;
    const connectionLabel = maintenanceActive
        ? 'Market data is under maintenance'
        : !active
            ? 'Scanner paused'
            : liveCount === markets.length
                ? `Live on all ${liveCount} continuous markets`
                : liveCount > 0
                    ? `Live on ${liveCount} of ${markets.length} continuous markets`
                    : connectionStatus === 'closed'
                        ? 'Reconnecting to the site Deriv connection'
                        : 'Waiting for one-minute candle updates';

    return (
        <section className='eob-board' aria-label='Even Odd Strategy 2 signals'>
            <div className='eob-board__heading'>
                <div>
                    <h2>Even / Odd Strategy 2</h2>
                    <p>One-minute candles · Bollinger 20/2 · RSI 14 · MACD 12/26/9 · Continuous Volatility only</p>
                </div>
                <div className='eob-board__heading-actions'>
                    <span className='eob-board__interval'>1-MINUTE CANDLES</span>
                    <button
                        type='button'
                        className={`eob-board__toggle${active ? ' eob-board__toggle--active' : ''}`}
                        onClick={onToggle}
                        disabled={maintenanceActive}
                    >
                        {active ? 'Pause' : 'Resume'}
                    </button>
                </div>
            </div>

            <div className={`eob-board__connection${liveCount ? ' eob-board__connection--live' : ''}`} role='status'>
                <span className='eob-board__connection-dot' />
                <span>{connectionLabel}</span>
                <span className='eob-board__connection-count'>{liveCount}/{markets.length}</span>
            </div>

            <div className='eob-strategy2__assumptions'>
                <strong>Working interpretations:</strong> “slender” means current band width is at or below the prior
                20-candle median; dark green is positive/rising MACD for EVEN, dark red is negative/falling MACD for ODD.
                RSI caps count entries during one continuous RSI zone (45–55: 10; EVEN 60–70 or ODD 30–40: 5) and
                reset when the zone changes or RSI leaves those ranges. Save &amp; Run waits for OOE/EEO patterns.
            </div>

            <div className='eob-board__grid'>
                {displayMarkets.map(({
                    symbol,
                    feed,
                    feedFresh,
                    candleCloseCountdown,
                    displayAnalysis: analysis,
                    displayCandles,
                    selection,
                    isRecent,
                    loadSecondsLeft,
                }) => {
                    const side = selection.side;
                    const isEven = side === 'EVEN';
                    const checks = [
                        { label: 'Slender Bollinger Bands', met: analysis.bandIsSlender },
                        { label: `Close ${isEven ? 'above' : 'below'} middle band`, met: analysis.priceVsMiddle === (isEven ? 'ABOVE' : 'BELOW') },
                        { label: `MACD ${isEven ? 'positive and rising' : 'negative and falling'}`, met: isEven
                            ? analysis.macdHistogram !== null && analysis.macdHistogram > 0 && analysis.macdTrend === 'RISING'
                            : analysis.macdHistogram !== null && analysis.macdHistogram < 0 && analysis.macdTrend === 'FALLING' },
                        { label: `RSI ${analysis.rsiZone ?? 'out of range'} · max ${analysis.runCap} entries`, met: isEven
                            ? analysis.rsiAllowsEven
                            : analysis.rsiAllowsOdd },
                    ];
                    const width = analysis.bollingerWidth;
                    const medianWidth = analysis.medianBollingerWidth;
                    const statusLabel = isRecent
                        ? `RECENT · LOAD ${loadSecondsLeft}s`
                        : `READY ${side}`;

                    return (
                        <article key={symbol.code} className='eob-board__market'>
                            <div className='eob-board__market-header'>
                                <div>
                                    <strong>{symbol.short}</strong>
                                    <span>{symbol.label} · {symbol.code}</span>
                                </div>
                                <span className={`eob-board__status eob-board__status--${feed.feedStatus}`}>
                                    {feed.feedStatus === 'live' && feedFresh ? 'Live' : feed.feedStatus}
                                </span>
                            </div>

                            <MiniCandleChart candles={displayCandles} label={symbol.label} />

                            <div
                                className={`eob-board__candle-countdown${feedFresh ? ' eob-board__candle-countdown--live' : ''}`}
                                role='timer'
                                aria-live='off'
                                aria-label={
                                    feedFresh
                                        ? `One-minute candle closes in ${formatCandleCloseCountdown(candleCloseCountdown)}`
                                        : 'Waiting for live data to show candle close countdown'
                                }
                                data-testid='candle-close-countdown'
                            >
                                <span>1-minute candle closes in</span>
                                <strong>{feedFresh ? formatCandleCloseCountdown(candleCloseCountdown) : 'Waiting'}</strong>
                            </div>

                            <div className={`eob-board__signal eob-board__signal--${side.toLowerCase()}${isRecent ? ' eob-board__signal--recent' : ''}`}>
                                <span className='eob-board__signal-dot' />
                                <strong>{statusLabel}</strong>
                            </div>

                            <div className='eob-board__quality-checks' aria-label={`${side} Strategy 2 conditions`}>
                                {checks.map(check => (
                                    <span
                                        className={`eob-board__quality-check${check.met ? ' eob-board__quality-check--met' : ''}`}
                                        key={check.label}
                                    >
                                        <i aria-hidden='true'>{check.met ? '✓' : '·'}</i>{check.label}
                                    </span>
                                ))}
                            </div>

                            <div className='eob-board__conditions'>
                                <div><span>RSI 14</span><strong>{analysis.rsi?.toFixed(2) ?? 'Waiting'}</strong></div>
                                <div><span>RSI zone cap</span><strong>{analysis.runCap || 'No entries'}</strong></div>
                                <div>
                                    <span>Bollinger width / median</span>
                                    <strong>{width === null || medianWidth === null
                                        ? 'Waiting'
                                        : `${(width * 100).toFixed(3)}% / ${(medianWidth * 100).toFixed(3)}%`}</strong>
                                </div>
                                <div>
                                    <span>MACD histogram</span>
                                    <strong>{analysis.macdHistogram === null
                                        ? 'Waiting'
                                        : `${analysis.macdHistogram > 0 ? '+' : ''}${analysis.macdHistogram.toPrecision(4)} · ${analysis.macdTrend.toLowerCase()}`}</strong>
                                </div>
                            </div>

                            {feed.error && <p className='eob-board__error'>{feed.error}</p>}

                            <button
                                type='button'
                                className='eob-board__trade'
                                disabled={!feedFresh || maintenanceActive}
                                title={isRecent
                                    ? `This setup qualified moments ago. Load it within ${loadSecondsLeft} seconds while the feed stays fresh.`
                                    : 'All Strategy 2 indicator conditions passed with fresh live data'}
                                onClick={() => {
                                    if (isReady(analysis, feedFresh) || isRecent) onSelectSignal(selection);
                                }}
                            >
                                Configure &amp; Run Strategy 2
                            </button>
                        </article>
                    );
                })}
                {displayMarkets.length === 0 && (
                    <p className='eob-board__empty' role='status'>
                        {active
                            ? 'No qualified Strategy 2 setups right now. The bot waits for the parity entry pattern after Save & Run.'
                            : 'Scanner paused. Resume to look for qualified Strategy 2 setups.'}
                    </p>
                )}
            </div>
        </section>
    );
}
