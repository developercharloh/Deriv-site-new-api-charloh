import React, { useEffect, useMemo, useState } from 'react';
import { DERIV_CONTINUOUS_VOLATILITIES, type DerivVolatility } from '@/utils/deriv-volatilities';
import {
    analyzeEvenOddBeastCandles,
    getEvenOddBeastDigitPlace,
    type EvenOddBeastAnalysis,
} from '@/utils/even-odd-beast-strategy';
import type { EvenOddStrategy2Analysis } from '@/utils/even-odd-strategy-2';
import type { EvenOddStrategy3Analysis } from '@/utils/even-odd-strategy-3';
import type { EvenOddStrategy4Analysis } from '@/utils/even-odd-strategy-4';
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
import './even-odd-beast-signal-board.scss';

const LIVE_TICK_MAX_AGE_MS = 2_500;
export const EVEN_ODD_SIGNAL_LOAD_GRACE_MS = 15_000;
const RETAINABLE_SIGNAL_REASONS = new Set<EvenOddBeastAnalysis['reason']>([
    'indicator_conditions_not_met',
    'decimal_digits_do_not_match',
]);
type FeedStatus = 'connecting' | 'warming' | 'live' | 'reconnecting' | 'error';

export const getSecondsUntilCandleClose = (serverEpoch: number | null): number | null => {
    if (serverEpoch === null || !Number.isFinite(serverEpoch)) return null;
    const elapsed = ((serverEpoch % MATCHES_CANDLE_SECONDS) + MATCHES_CANDLE_SECONDS) % MATCHES_CANDLE_SECONDS;
    return Math.max(0, Math.ceil(MATCHES_CANDLE_SECONDS - elapsed));
};

export const formatCandleCloseCountdown = (secondsRemaining: number | null): string => {
    if (secondsRemaining === null || !Number.isFinite(secondsRemaining)) return 'Waiting';
    const seconds = Math.max(0, Math.floor(secondsRemaining));
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
};

interface MarketFeed {
    candles: Candle[];
    pipSize: number | null;
    feedStatus: FeedStatus;
    serverEpoch: number | null;
    lastTickAt: number | null;
    error?: string;
}

export interface EvenOddBeastSignalSelection {
    strategy?: '1';
    symbol: DerivVolatility;
    side: 'EVEN' | 'ODD';
    analysis: EvenOddBeastAnalysis;
}

export interface EvenOddStrategy2SignalSelection {
    strategy: '2';
    symbol: DerivVolatility;
    side: 'EVEN' | 'ODD';
    analysis: EvenOddStrategy2Analysis;
}

export interface EvenOddStrategy3SignalSelection {
    strategy: '3';
    symbol: DerivVolatility;
    side: 'EVEN' | 'ODD';
    analysis: EvenOddStrategy3Analysis;
    entryDigit: number;
}

export interface EvenOddStrategy4SignalSelection {
    strategy: '4';
    symbol: DerivVolatility;
    side: 'EVEN' | 'ODD';
    analysis: EvenOddStrategy4Analysis;
}

export type EvenOddSignalSelection =
    | EvenOddBeastSignalSelection
    | EvenOddStrategy2SignalSelection
    | EvenOddStrategy3SignalSelection
    | EvenOddStrategy4SignalSelection;

interface RetainedEvenOddSignal {
    selection: EvenOddBeastSignalSelection;
    candles: Candle[];
    qualifiedAt: number;
}

interface EvenOddBeastSignalBoardProps {
    active: boolean;
    onToggle: () => void;
    maintenanceActive: boolean;
    onSelectSignal: (selection: EvenOddSignalSelection) => void;
}

export const hasStrongEvenOddBeastSignal = (
    analysis: EvenOddBeastAnalysis,
): analysis is EvenOddBeastAnalysis & { signal: 'EVEN' | 'ODD' } => {
    if (analysis.signal === 'EVEN') {
        return analysis.setupSignal === 'EVEN' && analysis.evenConditions && analysis.matchedDigit !== null;
    }
    if (analysis.signal === 'ODD') {
        return analysis.setupSignal === 'ODD' && analysis.oddConditions && analysis.matchedDigit !== null;
    }
    return false;
};

export const canTradeEvenOddBeastSignal = (
    analysis: EvenOddBeastAnalysis,
    feedFresh: boolean,
): analysis is EvenOddBeastAnalysis & { signal: 'EVEN' | 'ODD' } =>
    feedFresh && hasStrongEvenOddBeastSignal(analysis);

export const shouldKeepEvenOddSignalForLoad = ({
    signalCandleTime,
    currentAnalysis,
    feedFresh,
    qualifiedAt,
    now,
}: {
    signalCandleTime: number | null;
    currentAnalysis: EvenOddBeastAnalysis;
    feedFresh: boolean;
    qualifiedAt: number;
    now: number;
}): boolean => {
    const age = now - qualifiedAt;
    return feedFresh &&
        signalCandleTime !== null &&
        currentAnalysis.candleTime === signalCandleTime &&
        RETAINABLE_SIGNAL_REASONS.has(currentAnalysis.reason) &&
        age >= 0 &&
        age <= EVEN_ODD_SIGNAL_LOAD_GRACE_MS;
};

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

export function MiniCandleChart({ candles, label }: { candles: Candle[]; label: string }) {
    const visible = candles.slice(-32);
    if (!visible.length) {
        return <div className='eob-board__chart eob-board__chart--empty'>Waiting for one-minute candle history…</div>;
    }

    const width = 320;
    const height = 94;
    const top = 7;
    const bottom = 80;
    const prices = visible.flatMap(candle => [candle.high, candle.low]);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const range = max - min || Math.max(Math.abs(max) * 0.0001, 1);
    const step = width / visible.length;
    const bodyWidth = Math.max(2, Math.min(7, step * 0.58));
    const y = (price: number) => bottom - ((price - min) / range) * (bottom - top);

    return (
        <svg className='eob-board__chart' viewBox={`0 0 ${width} ${height}`} role='img' aria-label={`${label} one-minute candles`}>
            <line x1='0' x2={width} y1={bottom + 4} y2={bottom + 4} className='eob-board__chart-divider' />
            {visible.map((candle, index) => {
                const center = (index + 0.5) * step;
                const open = y(candle.open);
                const close = y(candle.close);
                const up = candle.close >= candle.open;
                return (
                    <g key={`${candle.time}-${index}`} className={up ? 'eob-board__candle--up' : 'eob-board__candle--down'}>
                        <line x1={center} x2={center} y1={y(candle.high)} y2={y(candle.low)} className='eob-board__wick' />
                        <rect
                            x={center - bodyWidth / 2}
                            y={Math.min(open, close)}
                            width={bodyWidth}
                            height={Math.max(1, Math.abs(close - open))}
                            className='eob-board__body'
                        />
                    </g>
                );
            })}
            <text x='4' y='91' className='eob-board__chart-label'>1-minute candles · latest 32</text>
        </svg>
    );
}

function setupStatus(
    analysis: EvenOddBeastAnalysis,
    feedFresh: boolean,
    active: boolean,
    digitPlace: 2 | 3 = 2,
) {
    if (!active) return { label: 'Paused', ready: false };
    if (!feedFresh) return { label: 'Waiting for live data', ready: false };
    if (hasStrongEvenOddBeastSignal(analysis) && analysis.signal === 'EVEN') {
        return { label: 'STRONG EVEN · ALL 6/6 CHECKS PASS', ready: true };
    }
    if (hasStrongEvenOddBeastSignal(analysis) && analysis.signal === 'ODD') {
        return { label: 'STRONG ODD · ALL 6/6 CHECKS PASS', ready: true };
    }
    if (analysis.reason === 'indicator_conditions_not_met' || analysis.reason === 'decimal_digits_do_not_match') {
        const candidateSide = analysis.candleColor === 'RED' ? 'EVEN' : 'ODD';
        const checks = getEvenOddSetupChecks(analysis, candidateSide, digitPlace);
        const passed = checks.filter(check => check.met).length;
        return { label: `WEAK CONDITIONS · ${passed}/6 ${candidateSide} CHECKS · NOT TRADEABLE`, ready: false };
    }
    return { label: 'Waiting for a complete setup', ready: false };
}

function getEvenOddSetupChecks(
    analysis: EvenOddBeastAnalysis,
    side: 'EVEN' | 'ODD',
    digitPlace: 2 | 3,
) {
    const even = side === 'EVEN';
    return [
        { label: `${even ? 'Red' : 'Green'} candle`, met: analysis.candleColor === (even ? 'RED' : 'GREEN') },
        { label: `Close ${even ? 'below' : 'above'} MA9`, met: analysis.priceVsMovingAverage === (even ? 'BELOW' : 'ABOVE') },
        { label: `MA9 ${even ? 'falling' : 'rising'}`, met: analysis.movingAverageTrend === (even ? 'FALLING' : 'RISING') },
        { label: `MACD histogram ${even ? 'negative' : 'positive'}`, met: analysis.macdHistogram !== null && (even ? analysis.macdHistogram < 0 : analysis.macdHistogram > 0) },
        { label: `MACD ${even ? 'falling' : 'rising'}`, met: analysis.macdTrend === (even ? 'FALLING' : 'RISING') },
        { label: `Candle and MA9 ${digitPlace === 3 ? '3rd' : '2nd'} decimal digits match`, met: analysis.matchedDigit !== null },
    ];
}

export function EvenOddBeastSignalBoard({
    active,
    onToggle,
    maintenanceActive,
    onSelectSignal,
}: EvenOddBeastSignalBoardProps) {
    const [feeds, setFeeds] = useState<Record<string, MarketFeed>>(makeInitialFeeds);
    const [recentSignals, setRecentSignals] = useState<Record<string, RetainedEvenOddSignal>>({});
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
                    .sort((a, b) => a.time - b.time)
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
        const analysis = analyzeEvenOddBeastCandles({
            candles: feed.candles,
            pipSize: feed.pipSize,
            expectedCandleTime,
            symbol: symbol.code,
        });
        return {
            symbol,
            feed,
            feedFresh,
            candleCloseCountdown: getSecondsUntilCandleClose(serverNow),
            analysis,
            status: setupStatus(analysis, feedFresh, active, getEvenOddBeastDigitPlace(symbol.code)),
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
                if (!maintenanceActive && canTradeEvenOddBeastSignal(market.analysis, market.feedFresh)) {
                    mutable()[code] = {
                        selection: {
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
                if (
                    retained &&
                    !shouldKeepEvenOddSignalForLoad({
                        signalCandleTime: retained.selection.analysis.candleTime,
                        currentAnalysis: market.analysis,
                        feedFresh: market.feedFresh && !maintenanceActive,
                        qualifiedAt: retained.qualifiedAt,
                        now: clockNow,
                    })
                ) {
                    delete mutable()[code];
                }
            }

            return next;
        });
    }, [clockNow, maintenanceActive, markets]);

    const displayMarkets = useMemo(() => markets.flatMap(market => {
        if (maintenanceActive) return [];
        if (canTradeEvenOddBeastSignal(market.analysis, market.feedFresh)) {
            return [{
                ...market,
                displayAnalysis: market.analysis,
                displayCandles: market.feed.candles,
                isRecent: false,
                loadSecondsLeft: 0,
            }];
        }

        const retained = recentSignals[market.symbol.code];
        if (!retained || !shouldKeepEvenOddSignalForLoad({
            signalCandleTime: retained.selection.analysis.candleTime,
            currentAnalysis: market.analysis,
            feedFresh: market.feedFresh,
            qualifiedAt: retained.qualifiedAt,
            now: clockNow,
        })) return [];

        return [{
            ...market,
            displayAnalysis: retained.selection.analysis,
            displayCandles: retained.candles,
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
        <section className='eob-board' aria-label='Even Odd Beast setup signals'>
            <div className='eob-board__heading'>
                <div>
                    <h2>Even / Odd Setups</h2>
                    <p>One-minute candles · MA9 · MACD 12/26/9 · Continuous Volatility Indices only</p>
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

            <div className='eob-board__rule'>
                ODD: green candle above a rising MA9, with a positive and rising MACD histogram.
                EVEN: red candle below a falling MA9, with a negative and falling MACD histogram.
                Only setups passing every condition, including matching candle and MA9 decimal digits, are shown.
                1HZ15V, 1HZ30V, and 1HZ90V use the third decimal place; other markets use the second.
                Qualification does not guarantee profit.
            </div>

            <div className='eob-board__grid'>
                {displayMarkets.map(({
                    symbol,
                    feed,
                    feedFresh,
                    candleCloseCountdown,
                    displayAnalysis: analysis,
                    displayCandles,
                    isRecent,
                    loadSecondsLeft,
                }) => {
                    const canTrade = canTradeEvenOddBeastSignal(analysis, feedFresh);
                    const histogram = analysis.macdHistogram;
                    const candidateSide = analysis.candleColor === 'RED' ? 'EVEN' : 'ODD';
                    const digitPlace = getEvenOddBeastDigitPlace(symbol.code);
                    const setupChecks = getEvenOddSetupChecks(analysis, candidateSide, digitPlace);
                    const statusLabel = isRecent
                        ? `RECENT · LOAD ${loadSecondsLeft}s`
                        : setupStatus(analysis, feedFresh, active, getEvenOddBeastDigitPlace(symbol.code)).label;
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

                            <div className={`eob-board__signal eob-board__signal--${analysis.signal.toLowerCase()}${isRecent ? ' eob-board__signal--recent' : ''}`}>
                                <span className='eob-board__signal-dot' />
                                <strong>{statusLabel}</strong>
                            </div>

                            <div className='eob-board__quality-checks' aria-label={`${candidateSide} setup conditions`}>
                                {setupChecks.map(check => (
                                    <span className='eob-board__quality-check eob-board__quality-check--met' key={check.label}>
                                        <i aria-hidden='true'>✓</i>{check.label}
                                    </span>
                                ))}
                            </div>

                            <div className='eob-board__conditions'>
                                <div><span>Candle</span><strong>{analysis.candleColor}</strong></div>
                                <div><span>Close vs MA9</span><strong>{analysis.priceVsMovingAverage}</strong></div>
                                <div><span>MA9 trend</span><strong>{analysis.movingAverageTrend}</strong></div>
                                <div>
                                    <span>MACD histogram</span>
                                    <strong>
                                        {histogram === null ? 'Waiting' : `${histogram > 0 ? '+' : ''}${histogram.toPrecision(4)} · ${analysis.macdTrend.toLowerCase()}`}
                                    </strong>
                                </div>
                            </div>

                            {feed.error && <p className='eob-board__error'>{feed.error}</p>}

                            <button
                                type='button'
                                className='eob-board__trade'
                                disabled={!canTrade || maintenanceActive}
                                title={isRecent
                                    ? `This live setup qualified moments ago. Load it within ${loadSecondsLeft} seconds while the feed stays fresh.`
                                    : 'All six Even/Odd checks passed with fresh live data'}
                                onClick={() => {
                                    if (canTradeEvenOddBeastSignal(analysis, feedFresh)) {
                                        onSelectSignal({ symbol, side: analysis.signal, analysis });
                                    }
                                }}
                            >
                                Trade with Even Odd Beast
                            </button>
                        </article>
                    );
                })}
                {displayMarkets.length === 0 && (
                    <p className='eob-board__empty' role='status'>
                        {active ? 'No qualified setups right now. Incomplete setups are hidden.' : 'Scanner paused. Resume to look for qualified setups.'}
                    </p>
                )}
            </div>
        </section>
    );
}
