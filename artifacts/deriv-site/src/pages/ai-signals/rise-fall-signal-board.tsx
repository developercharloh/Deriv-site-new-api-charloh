import React, { useEffect, useMemo, useState } from 'react';
import { DERIV_VOLATILITIES } from '@/utils/deriv-volatilities';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { useApiBase } from '@/hooks/useApiBase';
import {
    mergeCandle,
    normalizeCandle,
    type Candle,
} from './matches-signal-strategy';
import { subscribeToMatchesCandleFeed, type MatchesCandleApi } from './matches-candle-feed';
import {
    analyzeRiseFallCandles,
    calculateHullMovingAverageSeries,
    RISE_FALL_AD_LENGTH,
    RISE_FALL_AROON_PERIOD,
    RISE_FALL_CANDLE_SECONDS,
    RISE_FALL_HISTORY_COUNT,
    RISE_FALL_HMA_PERIOD,
    RISE_FALL_MACD_FAST_PERIOD,
    RISE_FALL_MACD_SIGNAL_PERIOD,
    RISE_FALL_MACD_SLOW_PERIOD,
    RISE_FALL_RSI_PERIOD,
    RISE_FALL_STOCH_D_SMOOTHING,
    RISE_FALL_STOCH_K_SMOOTHING,
    RISE_FALL_STOCH_PERIOD,
    shouldRetainRiseFallSignal,
    type RiseFallAnalysis,
    type RiseFallSide,
} from './rise-fall-strategy';
import {
    analyzeRiseFallStrategy2Candles,
    RISE_FALL_2_CHAIKIN_RANGE_PERIOD,
    RISE_FALL_2_CHAIKIN_ROC_PERIOD,
    RISE_FALL_2_CHAIKIN_SMOOTHING_PERIOD,
    RISE_FALL_2_CONNORS_PRICE_RSI_PERIOD,
    RISE_FALL_2_CONNORS_RANK_PERIOD,
    RISE_FALL_2_CONNORS_STREAK_RSI_PERIOD,
    RISE_FALL_2_KST_MIN_GAP,
    RISE_FALL_2_KST_ROC_PERIODS,
    RISE_FALL_2_KST_SIGNAL_PERIOD,
    RISE_FALL_2_KST_SMOOTHING_PERIODS,
    RISE_FALL_2_MACD_FAST_PERIOD,
    RISE_FALL_2_MACD_SIGNAL_PERIOD,
    RISE_FALL_2_MACD_SLOW_PERIOD,
    type RiseFallStrategy2Checks,
    type RiseFallStrategy2Analysis,
} from './rise-fall-strategy-2';
import './rise-fall-signal-board.scss';

const LIVE_TICK_MAX_AGE_MS = 2_500;
type RiseFallStrategyId = '1' | '2';
type RiseFallBoardAnalysis = RiseFallAnalysis | RiseFallStrategy2Analysis;

interface LockedRiseFallSignal {
    strategy: RiseFallStrategyId;
    symbolCode: string;
    symbolLabel: string;
    side: RiseFallSide;
    candleTime: number;
    lockedAt: number;
    analysis: RiseFallBoardAnalysis;
    candles: Candle[];
}

interface MarketFeed {
    candles: Candle[];
    feedStatus: 'connecting' | 'warming' | 'live' | 'reconnecting' | 'error';
    serverEpoch: number | null;
    lastTickAt: number | null;
    error?: string;
}

interface RiseFallSignalBoardProps {
    active: boolean;
    onToggle: () => void;
    maintenanceActive: boolean;
    onSelectSignal?: (selection: RiseFallSignalSelection) => void;
}

export interface RiseFallSignalSelection {
    symbol: typeof DERIV_VOLATILITIES[number];
    side: RiseFallSide;
    candleTime: number;
    strategy: RiseFallStrategyId;
}

const makeInitialFeeds = (): Record<string, MarketFeed> => Object.fromEntries(
    DERIV_VOLATILITIES.map(symbol => [symbol.code, {
        candles: [],
        feedStatus: 'connecting' as const,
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

const formatPrice = (value: number | null): string =>
    value === null || !Number.isFinite(value) ? '—' : value.toPrecision(6);

const formatIndicator = (value: number | null, digits = 2): string =>
    value === null || !Number.isFinite(value) ? '—' : value.toFixed(digits);

const STRATEGY_2_CHECK_LABELS: Record<keyof RiseFallStrategy2Checks, string> = {
    chaikinVolatility: 'CV',
    kst: 'KST',
    connorsRsi: 'CRSI',
    macd: 'MACD',
};

const candleCloseCountdown = (serverEpoch: number | null): number | null => {
    if (serverEpoch === null || !Number.isFinite(serverEpoch)) return null;
    const elapsed = ((serverEpoch % RISE_FALL_CANDLE_SECONDS) + RISE_FALL_CANDLE_SECONDS) % RISE_FALL_CANDLE_SECONDS;
    return Math.max(0, Math.ceil(RISE_FALL_CANDLE_SECONDS - elapsed));
};

const formatCountdown = (seconds: number | null): string => {
    if (seconds === null) return 'Waiting';
    const safeSeconds = Math.max(0, Math.floor(seconds));
    return `${String(Math.floor(safeSeconds / 60)).padStart(2, '0')}:${String(safeSeconds % 60).padStart(2, '0')}`;
};

function MiniCandleChart({
    candles,
    symbolLabel,
    showHma,
}: {
    candles: Candle[];
    symbolLabel: string;
    showHma: boolean;
}) {
    const visible = candles.slice(-36);
    if (!visible.length) {
        return <div className='rfs-board__chart rfs-board__chart--empty'>Waiting for one-minute candle history…</div>;
    }

    const hmaSeries = showHma
        ? calculateHullMovingAverageSeries(candles.map(candle => candle.close), RISE_FALL_HMA_PERIOD)
        : [];
    const visibleHma = hmaSeries.slice(-visible.length);
    const hmaValues = visibleHma.filter((value): value is number => value !== null);
    const prices = [
        ...visible.flatMap(candle => [candle.high, candle.low]),
        ...hmaValues,
    ];
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const range = max - min || Math.max(Math.abs(max) * 0.0001, 1);
    const width = 320;
    const height = 116;
    const top = 8;
    const bottom = 91;
    const step = width / visible.length;
    const bodyWidth = Math.max(2, Math.min(7, step * 0.55));
    const y = (price: number) => bottom - ((price - min) / range) * (bottom - top);
    const hmaPath = visibleHma.flatMap((value, index) => value === null
        ? []
        : [`${index === 0 || visibleHma[index - 1] === null ? 'M' : 'L'} ${(index + 0.5) * step} ${y(value)}`]
    ).join(' ');

    return (
        <svg
            className='rfs-board__chart'
            viewBox={`0 0 ${width} ${height}`}
            role='img'
            aria-label={`${symbolLabel} one-minute candles${showHma ? ' with HMA 9' : ''}`}
        >
            <line x1='0' x2={width} y1={bottom + 4} y2={bottom + 4} className='rfs-board__chart-divider' />
            {visible.map((candle, index) => {
                const center = (index + 0.5) * step;
                const open = y(candle.open);
                const close = y(candle.close);
                const up = candle.close >= candle.open;
                return (
                    <g key={`${candle.time}-${index}`} className={up ? 'rfs-board__candle--up' : 'rfs-board__candle--down'}>
                        <line
                            x1={center}
                            x2={center}
                            y1={y(candle.high)}
                            y2={y(candle.low)}
                            className='rfs-board__wick'
                        />
                        <rect
                            x={center - bodyWidth / 2}
                            y={Math.min(open, close)}
                            width={bodyWidth}
                            height={Math.max(1, Math.abs(close - open))}
                            className='rfs-board__body'
                        />
                    </g>
                );
            })}
            {showHma && hmaPath && <path d={hmaPath} className='rfs-board__hma-line' />}
            <text x='4' y='108' className='rfs-board__chart-label'>
                1m candles{showHma ? ' · HMA 9' : ''} · {visible.length} bars
            </text>
        </svg>
    );
}

function getLockedChecks(analysis: RiseFallAnalysis, side: RiseFallSide) {
    const checks = side === 'RISE' ? analysis.riseChecks : analysis.fallChecks;
    const histogram = analysis.macdHistogram;
    const previousHistogram = analysis.previousMacdHistogram;
    return [
        {
            label: 'HMA 9',
            detail: `Close ${side === 'RISE' ? 'above' : 'below'} ${formatPrice(analysis.hma)}`,
            pass: checks.hma,
        },
        {
            label: 'Stoch RSI',
            detail: `K ${formatIndicator(analysis.stochRsiK)} ${side === 'RISE' ? '>' : '<'} D ${formatIndicator(analysis.stochRsiD)}`,
            pass: checks.stochRsi,
        },
        {
            label: 'Aroon 25',
            detail: `Up ${formatIndicator(analysis.aroonUp)} · Down ${formatIndicator(analysis.aroonDown)}`,
            pass: checks.aroon,
        },
        {
            label: 'Advance/Decline',
            detail: `${formatIndicator(analysis.advanceDecline)} ${side === 'RISE' ? '> 2' : '< 2'}`,
            pass: checks.advanceDecline,
        },
        {
            label: 'MACD 12/26/9',
            detail: `${histogram === null ? '—' : histogram.toPrecision(4)} · ${side === 'RISE' ? 'dark blue only (positive and rising)' : 'dark red only (negative and falling)'} · prev ${previousHistogram === null ? '—' : previousHistogram.toPrecision(4)}`,
            pass: checks.macd,
        },
    ];
}

function getStrategy2LockedChecks(analysis: RiseFallStrategy2Analysis, side: RiseFallSide) {
    const checks = side === 'RISE' ? analysis.riseChecks : analysis.fallChecks;
    const gap = analysis.kstGap;
    return [
        {
            label: `Chaikin Volatility ${RISE_FALL_2_CHAIKIN_RANGE_PERIOD}/${RISE_FALL_2_CHAIKIN_ROC_PERIOD}/${RISE_FALL_2_CHAIKIN_SMOOTHING_PERIOD}`,
            detail: `${formatIndicator(analysis.chaikinVolatility, 3)} ${side === 'RISE' ? '> 0' : '< 0'}`,
            pass: checks.chaikinVolatility,
        },
        {
            label: `KST ${[...RISE_FALL_2_KST_ROC_PERIODS, ...RISE_FALL_2_KST_SMOOTHING_PERIODS, RISE_FALL_2_KST_SIGNAL_PERIOD].join('/')}`,
            detail: `KST ${formatIndicator(analysis.kst, 3)} · signal ${formatIndicator(analysis.kstSignal, 3)} · gap ${gap === null ? '—' : `${formatIndicator(Math.abs(gap), 3)} points`}`,
            pass: checks.kst,
        },
        {
            label: `Connors RSI ${RISE_FALL_2_CONNORS_PRICE_RSI_PERIOD}/${RISE_FALL_2_CONNORS_STREAK_RSI_PERIOD}/${RISE_FALL_2_CONNORS_RANK_PERIOD}`,
            detail: `${formatIndicator(analysis.connorsRsi)} ${side === 'RISE' ? '> 50' : '< 50'}`,
            pass: checks.connorsRsi,
        },
        {
            label: `MACD ${RISE_FALL_2_MACD_FAST_PERIOD}/${RISE_FALL_2_MACD_SLOW_PERIOD}/${RISE_FALL_2_MACD_SIGNAL_PERIOD}`,
            detail: `${analysis.macdHistogram === null ? '—' : analysis.macdHistogram.toPrecision(4)} · ${side === 'RISE' ? 'dark green only (positive and rising)' : 'dark red only (negative and falling)'}`,
            pass: checks.macd,
        },
    ];
}

export function RiseFallSignalBoard({
    active,
    onToggle,
    maintenanceActive,
    onSelectSignal,
}: RiseFallSignalBoardProps) {
    const [feeds, setFeeds] = useState<Record<string, MarketFeed>>(makeInitialFeeds);
    const [selectedStrategy, setSelectedStrategy] = useState<RiseFallStrategyId>('1');
    const [lockedSignals, setLockedSignals] = useState<Record<string, LockedRiseFallSignal>>({});
    const [clockNow, setClockNow] = useState(Date.now());
    const { connectionStatus } = useApiBase();
    const api = api_base.api as unknown as MatchesCandleApi | null;

    useEffect(() => {
        if (!active || maintenanceActive || connectionStatus !== 'opened' || !api) {
            const status: MarketFeed['feedStatus'] = maintenanceActive
                ? 'error'
                : connectionStatus === 'closed' ? 'reconnecting' : 'connecting';
            setFeeds(previous => Object.fromEntries(
                DERIV_VOLATILITIES.map(symbol => [symbol.code, {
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
            DERIV_VOLATILITIES.map(symbol => [symbol.code, {
                ...previous[symbol.code],
                feedStatus: 'connecting' as const,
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
                    .map(item => normalizeCandle(item, RISE_FALL_CANDLE_SECONDS))
                    .filter((item): item is Candle => item !== null)
                    .sort((a, b) => a.time - b.time)
                    .slice(-RISE_FALL_HISTORY_COUNT);
                setFeeds(previous => updateFeed(previous, code, feed => ({
                    ...feed,
                    candles,
                    feedStatus: candles.length ? 'warming' : 'error',
                    error: candles.length ? undefined : 'No one-minute candles were returned.',
                })));
            },
            onCandle: (code, rawOhlc, serverTime) => {
                const candle = normalizeCandle(rawOhlc, RISE_FALL_CANDLE_SECONDS);
                const epoch = Number(serverTime ?? rawOhlc.epoch);
                if (!candle || !Number.isFinite(epoch)) return;
                setFeeds(previous => updateFeed(previous, code, feed => ({
                    ...feed,
                    candles: mergeCandle(feed.candles, candle, RISE_FALL_HISTORY_COUNT),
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

    const markets = useMemo(() => DERIV_VOLATILITIES.map(symbol => {
        const feed = feeds[symbol.code];
        const feedFresh = active &&
            feed.feedStatus === 'live' &&
            feed.lastTickAt !== null &&
            clockNow - feed.lastTickAt <= LIVE_TICK_MAX_AGE_MS;
        const serverNow = feed.serverEpoch !== null && feed.lastTickAt !== null
            ? feed.serverEpoch + Math.max(0, (clockNow - feed.lastTickAt) / 1_000)
            : null;
        const currentCandleTime = feed.candles[feed.candles.length - 1]?.time ?? null;
        const expectedCandleTime = serverNow === null
            ? currentCandleTime ?? 0
            : Math.floor(serverNow / RISE_FALL_CANDLE_SECONDS) * RISE_FALL_CANDLE_SECONDS;
        return {
            symbol,
            feed,
            feedFresh,
            currentCandleTime,
            serverNow,
            analysis1: analyzeRiseFallCandles({
                candles: feed.candles,
                expectedCandleTime,
            }),
            analysis2: analyzeRiseFallStrategy2Candles({
                candles: feed.candles,
                expectedCandleTime,
            }),
        };
    }), [active, clockNow, feeds]);

    useEffect(() => {
        setLockedSignals(previous => {
            let next = previous;
            const mutable = () => {
                if (next === previous) next = { ...previous };
                return next;
            };

            for (const market of markets) {
                const code = market.symbol.code;
                for (const strategy of ['1', '2'] as const) {
                    const key = `${strategy}:${code}`;
                    const analysis = strategy === '1' ? market.analysis1 : market.analysis2;
                    const currentLock = previous[key];
                    if (currentLock && shouldRetainRiseFallSignal({
                        signalCandleTime: currentLock.candleTime,
                        currentCandleTime: market.currentCandleTime,
                        feedFresh: market.feedFresh && !maintenanceActive,
                    })) continue;

                    if (currentLock) delete mutable()[key];

                    if (
                        maintenanceActive ||
                        !market.feedFresh ||
                        analysis.candleTime === null ||
                        (analysis.signal !== 'RISE' && analysis.signal !== 'FALL')
                    ) continue;

                    mutable()[key] = {
                        strategy,
                        symbolCode: code,
                        symbolLabel: market.symbol.label,
                        side: analysis.signal,
                        candleTime: analysis.candleTime,
                        lockedAt: clockNow,
                        analysis,
                        candles: market.feed.candles,
                    };
                }
            }
            return next;
        });
    }, [clockNow, maintenanceActive, markets]);

    const displaySignals = useMemo(() => markets.flatMap(market => {
        const locked = lockedSignals[`${selectedStrategy}:${market.symbol.code}`];
        if (
            !locked ||
            !market.feedFresh ||
            !shouldRetainRiseFallSignal({
                signalCandleTime: locked.candleTime,
                currentCandleTime: market.currentCandleTime,
                feedFresh: market.feedFresh && !maintenanceActive,
            })
        ) return [];
        return [{
            symbol: market.symbol,
            feed: market.feed,
            locked,
            serverNow: market.serverNow,
        }];
    }), [lockedSignals, maintenanceActive, markets, selectedStrategy]);

    const liveCount = markets.filter(market => market.feedFresh).length;
    const connectionLabel = maintenanceActive
        ? 'Market data is under maintenance'
        : !active
            ? 'Scanner paused'
            : liveCount === markets.length
                ? `Live on all ${liveCount} volatility markets`
                : liveCount > 0
                    ? `Live on ${liveCount} of ${markets.length} volatility markets`
                    : connectionStatus === 'closed'
                        ? 'Reconnecting to the site Deriv connection'
                        : 'Waiting for one-minute candle updates';

    return (
        <section className='rfs-board' aria-label={`Rise/Fall Strategy ${selectedStrategy} volatility signals`}>
            <div className='rfs-board__heading'>
                <div>
                    <h2>Rise / Fall · Strategy {selectedStrategy}</h2>
                    {selectedStrategy === '1' ? (
                        <p>
                            One-minute Deriv candles · HMA {RISE_FALL_HMA_PERIOD} · Stoch RSI {RISE_FALL_RSI_PERIOD}/{RISE_FALL_STOCH_PERIOD}/{RISE_FALL_STOCH_K_SMOOTHING}/{RISE_FALL_STOCH_D_SMOOTHING}
                            {' '}· Aroon {RISE_FALL_AROON_PERIOD} · Advance/Decline {RISE_FALL_AD_LENGTH} · MACD {RISE_FALL_MACD_FAST_PERIOD}/{RISE_FALL_MACD_SLOW_PERIOD}/{RISE_FALL_MACD_SIGNAL_PERIOD}
                        </p>
                    ) : (
                        <p>
                            One-minute Deriv candles · Chaikin Volatility 10/10/4 · KST 10/15/20/30 + 10/10/10/15 + signal 9
                            {' '}· Connors RSI 2/3/100 · MACD 12/26/9
                        </p>
                    )}
                </div>
                <div className='rfs-board__heading-actions'>
                    <label className='rfs-board__strategy-select'>
                        <span>Strategy</span>
                        <select
                            aria-label='Choose Rise/Fall signal strategy'
                            data-testid='select-rise-fall-strategy'
                            value={selectedStrategy}
                            onChange={event => setSelectedStrategy(event.target.value as RiseFallStrategyId)}
                        >
                            <option value='1'>Strategy 1</option>
                            <option value='2'>Strategy 2</option>
                        </select>
                    </label>
                    <span className='rfs-board__interval'>1-MINUTE CANDLES</span>
                    <button
                        type='button'
                        className={`rfs-board__toggle${active ? ' rfs-board__toggle--active' : ''}`}
                        data-testid='button-toggle-rise-fall-scan'
                        onClick={onToggle}
                        disabled={maintenanceActive}
                    >
                        {active ? 'Pause' : 'Resume'}
                    </button>
                </div>
            </div>

            <div className={`rfs-board__connection${liveCount ? ' rfs-board__connection--live' : ''}`} role='status'>
                <span className='rfs-board__connection-dot' />
                <span>{connectionLabel}</span>
                <span className='rfs-board__connection-count'>{liveCount}/{markets.length}</span>
            </div>

            <div className='rfs-board__rule'>
                {selectedStrategy === '1'
                    ? <>Rise: close above HMA, Stoch RSI K above D, Aroon Up above 70 and Down below 30,
                        Advance/Decline above 2, and MACD histogram positive and increasing. Fall uses the inverse
                        direction checks, Advance/Decline below 2, and a negative, decreasing MACD histogram.</>
                    : <>Rise: Chaikin Volatility above zero, KST above its signal line by more than 4 points,
                        Connors RSI above 50, and a positive, rising MACD histogram. Fall: Chaikin Volatility below
                        zero, KST signal above KST by more than 4 points, Connors RSI below 50, and a negative,
                        falling MACD histogram.</>}
                {' '}A qualifying signal locks to its market and candle until that one-minute candle closes. It is
                not traded automatically. Choose “Load signal” on a READY card to set the market and direction for
                Rise fall Signals bot V1.
            </div>

            <div className='rfs-board__grid'>
                {displaySignals.map(({ symbol, feed, locked, serverNow }) => {
                    const secondsLeft = candleCloseCountdown(serverNow);
                    const candleTime = new Date(locked.candleTime * 1_000).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                    });
                    const checks = locked.strategy === '1'
                        ? getLockedChecks(locked.analysis as RiseFallAnalysis, locked.side)
                        : getStrategy2LockedChecks(locked.analysis as RiseFallStrategy2Analysis, locked.side);
                    return (
                        <article
                            key={`${locked.strategy}:${symbol.code}:${locked.candleTime}`}
                            className={`rfs-board__signal rfs-board__signal--${locked.side.toLowerCase()}`}
                            data-testid={`card-rise-fall-signal-${symbol.code}`}
                            data-strategy={locked.strategy}
                        >
                            <div className='rfs-board__market-header'>
                                <div>
                                    <strong>{symbol.short}</strong>
                                    <span>{symbol.label} · {symbol.code}</span>
                                </div>
                                <span className={`rfs-board__feed-status rfs-board__feed-status--${feed.feedStatus}`}>
                                    {feed.feedStatus === 'live' ? 'Live' : feed.feedStatus}
                                </span>
                            </div>

                            <MiniCandleChart
                                candles={locked.candles}
                                symbolLabel={symbol.label}
                                showHma={locked.strategy === '1'}
                            />

                            <div className='rfs-board__locked-banner'>
                                <span className='rfs-board__locked-icon' aria-hidden='true'>●</span>
                                <strong data-testid={`status-rise-fall-signal-${symbol.code}`}>
                                    {locked.side} SIGNAL · READY
                                </strong>
                            </div>

                            <div className='rfs-board__lock-meta'>
                                <span>Signal candle: {candleTime}</span>
                                <span>Expires in {formatCountdown(secondsLeft)}</span>
                            </div>

                            <div className='rfs-board__checks' aria-label={`${locked.side} strategy checks`}>
                                {checks.map(check => (
                                    <div className='rfs-board__check' key={check.label}>
                                        <span className='rfs-board__check-mark' aria-hidden='true'>✓</span>
                                        <span className='rfs-board__check-label'>{check.label}</span>
                                        <strong>{check.detail}</strong>
                                    </div>
                                ))}
                            </div>

                            {onSelectSignal && (
                                <button
                                    type='button'
                                    className='rfs-board__load-signal'
                                    data-testid={`button-load-rise-fall-signal-${symbol.code}`}
                                    onClick={() => onSelectSignal({
                                        symbol,
                                        side: locked.side,
                                        candleTime: locked.candleTime,
                                        strategy: locked.strategy,
                                    })}
                                >
                                    Load signal
                                </button>
                            )}

                            {feed.error && <p className='rfs-board__error'>{feed.error}</p>}
                        </article>
                    );
                })}
                {displaySignals.length === 0 && (
                    <>
                        <p className='rfs-board__empty' role='status'>
                            {maintenanceActive
                                ? 'Waiting for Deriv market data to resume.'
                                : !active
                                    ? 'Scanner paused. Resume to watch for a complete five-indicator setup.'
                                    : liveCount === 0
                                        ? 'Connecting to Deriv and loading one-minute candles…'
                                    : selectedStrategy === '2'
                                        ? 'No READY signals right now. Current feed status, indicator values, and pass/fail checks are shown for each market below.'
                                        : 'No READY signals right now. All five indicator checks must pass on the same live candle.'}
                        </p>
                        {selectedStrategy === '2' && active && !maintenanceActive && (
                            <div className='rfs-board__diagnostics' data-testid='strategy-2-live-diagnostics' aria-label='Strategy 2 live market checks'>
                                {markets.map(market => {
                                    const analysis = market.analysis2;
                                    const getReason = () => {
                                        if (!market.feedFresh) {
                                            if (market.feed.error) return market.feed.error;
                                            if (market.feed.feedStatus === 'error') return 'Market feed error';
                                            if (market.feed.feedStatus === 'reconnecting') return 'Reconnecting to market feed';
                                            return 'Waiting for a fresh market tick';
                                        }
                                        if (analysis.reason === 'indicators_warming') {
                                            return `Warming indicators · ${market.feed.candles.length}/101 candles`;
                                        }
                                        if (analysis.reason === 'stale_candle') return 'Waiting for the current candle';
                                        if (analysis.reason === 'conditions_not_met') return 'No direction passes all four checks';
                                        if (analysis.reason === 'ready_rise') return 'Rise setup ready';
                                        if (analysis.reason === 'ready_fall') return 'Fall setup ready';
                                        return 'Waiting for one-minute candles';
                                    };
                                    const metricSummary = [
                                        `CV ${formatIndicator(analysis.chaikinVolatility, 2)}`,
                                        `KST gap ${formatIndicator(analysis.kstGap, 2)}`,
                                        `CRSI ${formatIndicator(analysis.connorsRsi, 1)}`,
                                        `MACD ${formatIndicator(analysis.macdHistogram, 5)}`,
                                    ].join(' · ');
                                    return (
                                        <article
                                            className='rfs-board__diagnostic-row'
                                            key={market.symbol.code}
                                            data-testid={`strategy-2-diagnostic-${market.symbol.code}`}
                                        >
                                            <div className='rfs-board__diagnostic-market'>
                                                <strong>{market.symbol.short}</strong>
                                                <span className={`rfs-board__feed-status rfs-board__feed-status--${market.feedFresh ? 'live' : market.feed.feedStatus}`}>
                                                    {market.feedFresh ? 'Live' : market.feed.feedStatus}
                                                </span>
                                                <small>{getReason()}</small>
                                            </div>
                                            <div className='rfs-board__diagnostic-results'>
                                                {(['RISE', 'FALL'] as const).map(side => {
                                                    const checks = side === 'RISE' ? analysis.riseChecks : analysis.fallChecks;
                                                    const passed = Object.values(checks).filter(Boolean).length;
                                                    return (
                                                        <div className='rfs-board__diagnostic-direction' key={side}>
                                                            <strong>{side === 'RISE' ? 'Rise' : 'Fall'} {passed}/4</strong>
                                                            <div>
                                                                {(Object.keys(STRATEGY_2_CHECK_LABELS) as Array<keyof RiseFallStrategy2Checks>).map(key => (
                                                                    <span
                                                                        className={`rfs-board__diagnostic-check${checks[key] ? ' rfs-board__diagnostic-check--pass' : ''}`}
                                                                        key={key}
                                                                    >
                                                                        {STRATEGY_2_CHECK_LABELS[key]} {checks[key] ? '✓' : '—'}
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                                <small>{metricSummary}</small>
                                            </div>
                                        </article>
                                    );
                                })}
                            </div>
                        )}
                    </>
                )}
            </div>
        </section>
    );
}
