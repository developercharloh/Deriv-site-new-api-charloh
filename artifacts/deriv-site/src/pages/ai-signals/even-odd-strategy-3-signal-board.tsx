import React, { useEffect, useMemo, useState } from 'react';
import { DERIV_CONTINUOUS_VOLATILITIES } from '@/utils/deriv-volatilities';
import {
    analyzeEvenOddStrategy3Ticks,
    rankEvenOddStrategy3Markets,
    type EvenOddStrategy3Analysis,
    type EvenOddStrategy3Tick,
} from '@/utils/even-odd-strategy-3';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { useApiBase } from '@/hooks/useApiBase';
import type { EvenOddSignalSelection } from './even-odd-beast-signal-board';
import {
    subscribeToEvenOddStrategy3Ticks,
    type EvenOddTickApi,
    type EvenOddTickFeedStatus,
} from './even-odd-strategy-3-tick-feed';

interface MarketFeed {
    ticks: EvenOddStrategy3Tick[];
    pipSize: number | null;
    feedStatus: EvenOddTickFeedStatus;
    lastTickAt: number | null;
    overlapKey: string | null;
    error?: string;
}

interface Props {
    active: boolean;
    onToggle: () => void;
    maintenanceActive: boolean;
    onSelectSignal: (selection: EvenOddSignalSelection) => void;
}

const LIVE_TICK_MAX_AGE_MS = 2_500;
const MAX_TICKS = 1_000;

const makeInitialFeeds = (): Record<string, MarketFeed> => Object.fromEntries(
    DERIV_CONTINUOUS_VOLATILITIES.map(symbol => [symbol.code, {
        ticks: [],
        pipSize: null,
        feedStatus: 'connecting' as EvenOddTickFeedStatus,
        lastTickAt: null,
        overlapKey: null,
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

const overlapKey = (tick: EvenOddStrategy3Tick) => `${tick.epoch}:${String(tick.quote)}`;

const getWaitingReason = (analysis: EvenOddStrategy3Analysis) => {
    if (!analysis.isReady) return `Warming history · ${analysis.tickCount}/1,000 ticks`;
    if (!analysis.least || !analysis.secondLeast) return 'Waiting for usable tick digits';
    if (!analysis.side) return 'The two least frequent digits have different parity';
    if (analysis.sidePercentage !== null && analysis.sidePercentage <= 50) {
        return `${analysis.side} side is ${formatPercent(analysis.sidePercentage)} · needs over 50%`;
    }
    if (analysis.supportingDigits.length < 2) {
        return `Need two other ${analysis.side.toLowerCase()} digits above 10%`;
    }
    return `Qualified ${analysis.side} pattern`;
};

const formatPercent = (value: number) => `${value.toFixed(1)}%`;

export function EvenOddStrategy3SignalBoard({
    active,
    onToggle,
    maintenanceActive,
    onSelectSignal,
}: Props) {
    const [feeds, setFeeds] = useState<Record<string, MarketFeed>>(makeInitialFeeds);
    const [clockNow, setClockNow] = useState(Date.now());
    const { connectionStatus } = useApiBase();
    const api = api_base.api as unknown as EvenOddTickApi | null;

    useEffect(() => {
        if (!active || maintenanceActive || connectionStatus !== 'opened' || !api) {
            const status: EvenOddTickFeedStatus = maintenanceActive
                ? 'error'
                : connectionStatus === 'closed' ? 'reconnecting' : 'connecting';
            setFeeds(previous => Object.fromEntries(
                DERIV_CONTINUOUS_VOLATILITIES.map(symbol => [symbol.code, {
                    ...previous[symbol.code],
                    feedStatus: status,
                    lastTickAt: null,
                    error: maintenanceActive ? 'Deriv market data is under maintenance.' : undefined,
                }]),
            ));
            return;
        }

        setFeeds(previous => Object.fromEntries(
            DERIV_CONTINUOUS_VOLATILITIES.map(symbol => [symbol.code, {
                ...previous[symbol.code],
                feedStatus: 'connecting' as EvenOddTickFeedStatus,
                lastTickAt: null,
                error: undefined,
            }]),
        ));

        return subscribeToEvenOddStrategy3Ticks({
            api,
            symbols: DERIV_CONTINUOUS_VOLATILITIES,
            onHistory: (code, ticks, pipSize) => setFeeds(previous => updateFeed(previous, code, feed => {
                const latest = ticks.slice(-MAX_TICKS);
                return {
                    ...feed,
                    ticks: latest,
                    pipSize,
                    overlapKey: latest.length ? overlapKey(latest[latest.length - 1]) : null,
                    feedStatus: 'warming',
                    error: undefined,
                };
            })),
            onTick: (code, tick, pipSize) => setFeeds(previous => updateFeed(previous, code, feed => {
                const isHistoryOverlap = feed.feedStatus === 'warming' &&
                    feed.overlapKey !== null &&
                    feed.overlapKey === overlapKey(tick);
                const ticks = isHistoryOverlap
                    ? feed.ticks
                    : [...feed.ticks, tick].slice(-MAX_TICKS);
                return {
                    ...feed,
                    ticks,
                    pipSize: pipSize ?? feed.pipSize,
                    overlapKey: null,
                    lastTickAt: Date.now(),
                    error: undefined,
                };
            })),
            onStatus: (code, feedStatus, error) => setFeeds(previous => updateFeed(previous, code, feed => ({
                ...feed,
                feedStatus,
                error,
                lastTickAt: feedStatus === 'reconnecting' || feedStatus === 'error' ? null : feed.lastTickAt,
            }))),
        });
    }, [active, api, connectionStatus, maintenanceActive]);

    useEffect(() => {
        if (!active) return;
        const timer = setInterval(() => setClockNow(Date.now()), 1_000);
        return () => clearInterval(timer);
    }, [active]);

    const markets = useMemo(() => rankEvenOddStrategy3Markets(
        DERIV_CONTINUOUS_VOLATILITIES.map(symbol => {
            const feed = feeds[symbol.code];
            const feedFresh = active &&
                feed.feedStatus === 'live' &&
                feed.lastTickAt !== null &&
                clockNow - feed.lastTickAt <= LIVE_TICK_MAX_AGE_MS;
            return {
                symbol,
                feed,
                feedFresh,
                analysis: analyzeEvenOddStrategy3Ticks(feed.ticks, feed.pipSize),
            };
        }),
    ), [active, clockNow, feeds]);

    const bestMarket = markets.find(market => market.feedFresh && market.analysis.isQualified);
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
                        : 'Waiting for 1-second tick histories';

    const runBestMarket = () => {
        const analysis = bestMarket?.analysis;
        if (!bestMarket || !analysis?.side || !analysis.secondLeast || !analysis.isQualified) return;
        onSelectSignal({
            strategy: '3',
            symbol: bestMarket.symbol,
            side: analysis.side,
            analysis,
            entryDigit: analysis.secondLeast.digit,
        });
    };

    return (
        <section className='eob-board eob3-board' aria-label='Even Odd Strategy 3 signals'>
            <div className='eob-board__heading'>
                <div>
                    <h2>Even / Odd Strategy 3</h2>
                    <p>Rolling 1,000-tick digit frequency · Continuous Volatility (1s) markets</p>
                </div>
                <div className='eob-board__heading-actions'>
                    <span className='eob-board__interval'>1-SECOND SCAN</span>
                    <button
                        type='button'
                        className={`eob-board__toggle${active ? ' eob-board__toggle--active' : ''}`}
                        onClick={onToggle}
                        disabled={maintenanceActive}
                        data-testid='strategy3-toggle-scanner'
                    >
                        {active ? 'Pause' : 'Resume'}
                    </button>
                </div>
            </div>

            <div className={`eob-board__connection${liveCount ? ' eob-board__connection--live' : ''}`} role='status' data-testid='strategy3-connection-status'>
                <span className='eob-board__connection-dot' />
                <span>{connectionLabel}</span>
                <span className='eob-board__connection-count'>{liveCount}/{markets.length}</span>
            </div>

            <div className='eob3-board__rule'>
                <strong>Qualification:</strong> the two rarest digits share a parity, that parity exceeds 50% of the last 1,000 digits,
                and at least two other digits of that parity each exceed 10%.
                Red marks the rarest digit; yellow marks the second rarest and is the entry trigger. Rankings put qualifying markets first,
                then sort by the number of supporting digits and the combined share of the strongest two. Equal-frequency digits use ascending digit order.
            </div>

            {bestMarket && (
                <div className='eob3-board__best' data-testid='strategy3-best-market'>
                    <div>
                        <span className='eob3-board__best-label'>BEST QUALIFYING MARKET</span>
                        <strong>{bestMarket.symbol.label} · {bestMarket.analysis.side}</strong>
                        <span>Entry digit {bestMarket.analysis.secondLeast?.digit} · Bot #11 stays on this market until Stop</span>
                    </div>
                    <button
                        type='button'
                        className='eob3-board__run'
                        onClick={runBestMarket}
                        data-testid='strategy3-save-run-best'
                    >
                        Configure &amp; Run
                    </button>
                </div>
            )}

            {!bestMarket && (
                <div className='eob3-board__waiting' role='status' data-testid='strategy3-no-qualified-market'>
                    {active
                        ? 'Waiting for a fresh market to meet the Strategy 3 rules.'
                        : 'Resume the scanner to rank live markets.'}
                </div>
            )}

            <div className='eob3-board__list' aria-label='Markets ranked from best to weakest'>
                {markets.map((market, index) => {
                    const { analysis, feed, feedFresh, symbol } = market;
                    const qualified = feedFresh && analysis.isQualified;
                    const status = maintenanceActive
                        ? 'Unavailable'
                        : !active
                            ? 'Paused'
                            : feed.error || (
                                feedFresh ? qualified ? `Ready ${analysis.side}` : getWaitingReason(analysis)
                                    : feed.feedStatus === 'live' ? 'Waiting for fresh tick' : feed.feedStatus
                            );
                    return (
                        <article
                            key={symbol.code}
                            className={`eob3-board__row${qualified ? ' eob3-board__row--qualified' : ''}${index === 0 && qualified ? ' eob3-board__row--best' : ''}`}
                            data-testid={`strategy3-market-${symbol.code}`}
                            aria-label={`${symbol.label}, rank ${index + 1}, ${status}`}
                        >
                            <span className='eob3-board__rank' aria-label={`Rank ${index + 1}`}>{String(index + 1).padStart(2, '0')}</span>
                            <div className='eob3-board__market'>
                                <strong>{symbol.short}</strong>
                                <span>{symbol.code}</span>
                            </div>
                            <div className='eob3-board__digits' aria-label={`${symbol.code} digit frequencies`}>
                                {analysis.least && (
                                    <span className='eob3-board__digit eob3-board__digit--least' data-testid={`strategy3-least-${symbol.code}`}>
                                        <b>{analysis.least.digit}</b>
                                        <small>RED · {formatPercent(analysis.least.percentage)}</small>
                                    </span>
                                )}
                                {analysis.secondLeast && (
                                    <span className='eob3-board__digit eob3-board__digit--second' data-testid={`strategy3-second-${symbol.code}`}>
                                        <b>{analysis.secondLeast.digit}</b>
                                        <small>YELLOW · ENTRY · {formatPercent(analysis.secondLeast.percentage)}</small>
                                    </span>
                                )}
                                {analysis.supportingDigits.map(item => (
                                    <span className='eob3-board__support' key={item.digit} data-testid={`strategy3-support-${symbol.code}-${item.digit}`}>
                                        {item.digit} · {formatPercent(item.percentage)}
                                    </span>
                                ))}
                                <span className='eob3-board__parity' data-testid={`strategy3-parity-${symbol.code}`}>
                                    EVEN {formatPercent(analysis.evenPercentage)} · ODD {formatPercent(analysis.oddPercentage)}
                                </span>
                                {!analysis.tickCount && <span className='eob3-board__empty'>Waiting for tick history</span>}
                            </div>
                            <div className={`eob3-board__status${qualified ? ' eob3-board__status--ready' : ''}`}>
                                <span>{status}</span>
                                <small>{analysis.tickCount}/1,000 ticks</small>
                            </div>
                        </article>
                    );
                })}
            </div>
        </section>
    );
}

