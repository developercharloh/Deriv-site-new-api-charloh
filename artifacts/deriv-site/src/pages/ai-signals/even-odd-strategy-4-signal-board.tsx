import React, { useEffect, useMemo, useState } from 'react';
import { DERIV_CONTINUOUS_VOLATILITIES } from '@/utils/deriv-volatilities';
import {
    analyzeEvenOddStrategy4Candles,
    hasStrongEvenOddStrategy4Signal,
    type EvenOddStrategy4Analysis,
} from '@/utils/even-odd-strategy-4';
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
    formatCandleCloseCountdown,
    getSecondsUntilCandleClose,
    MiniCandleChart,
    type EvenOddStrategy4SignalSelection,
} from './even-odd-beast-signal-board';

const LIVE_TICK_MAX_AGE_MS = 2_500;
type FeedStatus = 'connecting' | 'warming' | 'live' | 'reconnecting' | 'error';

interface MarketFeed {
    candles: Candle[];
    feedStatus: FeedStatus;
    serverEpoch: number | null;
    lastTickAt: number | null;
    error?: string;
}

interface Props {
    active: boolean;
    onToggle: () => void;
    maintenanceActive: boolean;
    onSelectSignal: (selection: EvenOddStrategy4SignalSelection) => void;
}

const makeInitialFeeds = (): Record<string, MarketFeed> => Object.fromEntries(
    DERIV_CONTINUOUS_VOLATILITIES.map(symbol => [symbol.code, {
        candles: [],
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

const reasonLabel = (analysis: EvenOddStrategy4Analysis) => {
    switch (analysis.reason) {
        case 'waiting_for_candles': return `Warming indicator history · ${analysis.candleCount} candles`;
        case 'stale_candle': return 'Waiting for the current one-minute candle';
        case 'neutral_candle': return 'Waiting for a green or red forming candle';
        case 'dema_not_touching_candle': return 'DEMA 9 is outside the forming candle';
        case 'indicator_directions_not_aligned': return 'Coppock and Mass Index directions do not qualify';
        case 'ready_even': return 'Ready for EVEN · red candle';
        case 'ready_odd': return 'Ready for ODD · green candle';
    }
};

const formatValue = (value: number | null, digits = 4) =>
    value === null ? 'Waiting' : value.toFixed(digits);

export function EvenOddStrategy4SignalBoard({
    active,
    onToggle,
    maintenanceActive,
    onSelectSignal,
}: Props) {
    const [feeds, setFeeds] = useState<Record<string, MarketFeed>>(makeInitialFeeds);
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
            onHistory: (code, rawCandles) => {
                const candles = rawCandles
                    .map(item => normalizeCandle(item))
                    .filter((item): item is Candle => item !== null)
                    .sort((left, right) => left.time - right.time)
                    .slice(-MATCHES_HISTORY_COUNT);
                setFeeds(previous => updateFeed(previous, code, feed => ({
                    ...feed,
                    candles,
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
        const analysis = analyzeEvenOddStrategy4Candles({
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
        <section className='eob-board eob4-board' aria-label='Even Odd Strategy 4 signals'>
            <div className='eob-board__heading'>
                <div>
                    <h2>Even / Odd Strategy 4</h2>
                    <p>DEMA + Coppock Curve + Mass Index · one-minute candles · Continuous Volatility (1s)</p>
                </div>
                <div className='eob-board__heading-actions'>
                    <span className='eob-board__interval'>1-MINUTE CANDLES</span>
                    <button
                        type='button'
                        className={`eob-board__toggle${active ? ' eob-board__toggle--active' : ''}`}
                        onClick={onToggle}
                        disabled={maintenanceActive}
                        data-testid='strategy4-toggle-scanner'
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

            <div className='eob4-board__rules'>
                <strong>Strategy 4 rules:</strong> DEMA 9 must overlap the forming candle. A red candle with Coppock and Mass Index
                both rising or both falling qualifies EVEN; a green candle with the two lines moving in opposite directions qualifies ODD.
                The bot waits for OOE/OOOE before EVEN and EEO/EEEO before ODD, then repeats only while the same indicator setup stays active.
                <br />
                <strong>Indicator note:</strong> Mass Index measures range expansion rather than trade direction, so “direction” here means its
                live slope. Coppock uses WMA 10 over ROC 14 + ROC 11; Mass Index uses EMA 10 and a 25-bar sum.
            </div>

            <div className='eob-board__grid'>
                {markets.map(({ symbol, feed, feedFresh, candleCloseCountdown, analysis }) => {
                    const ready = feedFresh && hasStrongEvenOddStrategy4Signal(analysis);
                    const status = maintenanceActive
                        ? 'Unavailable'
                        : !active
                            ? 'Paused'
                            : feed.error || (feedFresh ? reasonLabel(analysis) : 'Waiting for fresh candle updates');
                    const directionsMatch = analysis.coppockDirection !== 'WAITING' &&
                        analysis.coppockDirection !== 'FLAT' &&
                        analysis.coppockDirection === analysis.massIndexDirection;
                    const directionsOppose = analysis.coppockDirection !== 'WAITING' &&
                        analysis.coppockDirection !== 'FLAT' &&
                        analysis.massIndexDirection !== 'WAITING' &&
                        analysis.massIndexDirection !== 'FLAT' &&
                        analysis.coppockDirection !== analysis.massIndexDirection;
                    const checks = [
                        { label: 'Green candle → ODD', met: analysis.candleColor === 'GREEN' },
                        { label: 'Red candle → EVEN', met: analysis.candleColor === 'RED' },
                        { label: 'DEMA 9 touches candle', met: analysis.demaTouchesCandle },
                        { label: 'Coppock + Mass same → EVEN', met: directionsMatch },
                        { label: 'Coppock + Mass opposite → ODD', met: directionsOppose },
                    ];
                    return (
                        <article key={symbol.code} className='eob-board__market' data-testid={`strategy4-market-${symbol.code}`}>
                            <div className='eob-board__market-header'>
                                <div>
                                    <strong>{symbol.short}</strong>
                                    <span>{symbol.label} · {symbol.code}</span>
                                </div>
                                <span className={`eob-board__status eob-board__status--${feed.feedStatus}`}>
                                    {feed.feedStatus === 'live' && feedFresh ? 'Live' : feed.feedStatus}
                                </span>
                            </div>

                            <MiniCandleChart candles={feed.candles} label={symbol.label} />

                            <div
                                className={`eob-board__candle-countdown${feedFresh ? ' eob-board__candle-countdown--live' : ''}`}
                                role='timer'
                                aria-live='off'
                                aria-label={
                                    feedFresh
                                        ? `One-minute candle closes in ${formatCandleCloseCountdown(candleCloseCountdown)}`
                                        : 'Waiting for live data to show candle close countdown'
                                }
                            >
                                <span>Forming candle · {analysis.candleColor}</span>
                                <strong>{feedFresh ? formatCandleCloseCountdown(candleCloseCountdown) : 'Waiting'}</strong>
                            </div>

                            <div className={`eob-board__signal eob-board__signal--${analysis.signal === 'WAIT' ? 'waiting' : analysis.signal.toLowerCase()}`}>
                                <span className='eob-board__signal-dot' />
                                <strong>{ready ? `READY ${analysis.signal}` : status}</strong>
                            </div>

                            <div className='eob-board__quality-checks' aria-label='Strategy 4 conditions'>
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
                                <div><span>DEMA 9 · candle touch</span><strong>{formatValue(analysis.dema, 5)}</strong></div>
                                <div><span>Coppock 10/14/11 · direction</span><strong>{formatValue(analysis.coppock)} · {analysis.coppockDirection.toLowerCase()}</strong></div>
                                <div><span>Mass Index 10/25 · direction</span><strong>{formatValue(analysis.massIndex)} · {analysis.massIndexDirection.toLowerCase()}</strong></div>
                                <div><span>Indicator sample</span><strong>{analysis.candleCount} one-minute candles</strong></div>
                            </div>

                            {feed.error && <p className='eob-board__error'>{feed.error}</p>}

                            <button
                                type='button'
                                className='eob-board__trade'
                                disabled={!ready || maintenanceActive}
                                title={ready
                                    ? 'All Strategy 4 conditions passed with fresh one-minute data'
                                    : 'Wait for the candle, DEMA, and indicator rules to align'}
                                onClick={() => {
                                    if (ready) {
                                        onSelectSignal({
                                            strategy: '4',
                                            symbol,
                                            side: analysis.signal,
                                            analysis,
                                        });
                                    }
                                }}
                                data-testid={`strategy4-run-${symbol.code}`}
                            >
                                Configure &amp; Run Strategy 4
                            </button>
                        </article>
                    );
                })}
            </div>
        </section>
    );
}
