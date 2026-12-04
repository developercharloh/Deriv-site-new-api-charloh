import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useForm } from 'react-hook-form';
import type { RiseFallSignalSelection } from './rise-fall-signal-board';
import './rise-fall-signals-config.scss';

export interface RiseFallSignalsRunSettings {
    stake: number;
    takeProfit: number;
    stopLoss: number;
    martingale: number;
    maxTrades: number;
}

interface Props {
    selection: RiseFallSignalSelection;
    loading: boolean;
    error: string;
    onClose: () => void;
    onSave: (settings: RiseFallSignalsRunSettings) => void;
}

const STORAGE_KEY = 'ai-signals-rise-fall-v1-config';
const DEFAULTS: RiseFallSignalsRunSettings = {
    stake: 0.5,
    takeProfit: 10,
    stopLoss: 30,
    martingale: 2,
    maxTrades: 50,
};

const settingsSchema = z.object({
    stake: z.coerce.number().min(0.35, 'Stake must be at least $0.35.'),
    takeProfit: z.coerce.number().positive('Take profit must be greater than zero.'),
    stopLoss: z.coerce.number().positive('Stop loss must be greater than zero.'),
    martingale: z.coerce.number().min(1, 'Martingale must be at least 1×.'),
    maxTrades: z.coerce.number().int().min(1).max(10000),
});

function loadSettings(): RiseFallSignalsRunSettings {
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
        return {
            stake: Number.isFinite(Number(saved?.stake)) ? Number(saved.stake) : DEFAULTS.stake,
            takeProfit: Number.isFinite(Number(saved?.takeProfit)) ? Number(saved.takeProfit) : DEFAULTS.takeProfit,
            stopLoss: Number.isFinite(Number(saved?.stopLoss)) ? Number(saved.stopLoss) : DEFAULTS.stopLoss,
            martingale: Number.isFinite(Number(saved?.martingale)) ? Number(saved.martingale) : DEFAULTS.martingale,
            maxTrades: Number.isInteger(Number(saved?.maxTrades)) ? Number(saved.maxTrades) : DEFAULTS.maxTrades,
        };
    } catch {
        return DEFAULTS;
    }
}

export function RiseFallSignalsConfig({ selection, loading, error, onClose, onSave }: Props) {
    const [initialValues] = useState(loadSettings);
    const form = useForm<RiseFallSignalsRunSettings>({
        resolver: zodResolver(settingsSchema),
        defaultValues: initialValues,
    });

    const submit = form.handleSubmit(settings => {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
        } catch {
            // Keep the current run available even if browser storage is disabled.
        }
        onSave(settings);
    });

    const fields: Array<{
        name: keyof RiseFallSignalsRunSettings;
        label: string;
        min: string;
        step: string;
        testId: string;
    }> = [
        { name: 'stake', label: 'Stake ($)', min: '0.35', step: '0.01', testId: 'input-rise-fall-stake' },
        { name: 'takeProfit', label: 'Take Profit ($)', min: '0.01', step: '0.01', testId: 'input-rise-fall-take-profit' },
        { name: 'stopLoss', label: 'Stop Loss ($)', min: '0.01', step: '0.01', testId: 'input-rise-fall-stop-loss' },
        { name: 'martingale', label: 'Martingale (×)', min: '1', step: '0.1', testId: 'input-rise-fall-martingale' },
        { name: 'maxTrades', label: 'Maximum Trades', min: '1', step: '1', testId: 'input-rise-fall-max-trades' },
    ];

    return (
        <div
            className='ai-runcfg__overlay rfs-run-config__overlay'
            data-testid='rise-fall-config-overlay'
            onClick={() => { if (!loading) onClose(); }}
        >
            <section
                className='ai-runcfg rfs-run-config'
                role='dialog'
                aria-modal='true'
                aria-labelledby='rise-fall-config-title'
                onClick={event => event.stopPropagation()}
            >
                <header className='ai-runcfg__header'>
                    <span id='rise-fall-config-title'>
                        Rise fall Signals bot V1 · Strategy {selection.strategy}
                    </span>
                    <button
                        type='button'
                        className='ai-runcfg__close'
                        aria-label='Close setup'
                        data-testid='button-close-rise-fall-config'
                        disabled={loading}
                        onClick={onClose}
                    >
                        ×
                    </button>
                </header>

                <div className='ai-runcfg__sub' data-testid='text-rise-fall-locked-signal'>
                    Strategy {selection.strategy} locked signal: <strong>{selection.side}</strong> on{' '}
                    <strong>{selection.symbol.label}</strong> ({selection.symbol.code}). Direction and market
                    cannot be changed here.
                </div>

                <p className='rfs-run-config__rule'>
                    Your selected READY signal uses the one-minute candle analysis and locks the market and
                    direction. Save &amp; Run arms the bot; inside one minute, the third consecutive falling
                    price tick (FFF) triggers Rise, or the third consecutive rising tick (RRR) triggers Fall.
                    No reversal confirmation is required. The trigger starts continuous entries in the locked
                    direction; the bot does not recheck the setup before each trade.
                </p>

                <Form {...form}>
                    <form className='rfs-run-config__form' onSubmit={submit}>
                        <div className='rfs-run-config__fields'>
                            {fields.map(fieldConfig => (
                                <FormField
                                    key={fieldConfig.name}
                                    control={form.control}
                                    name={fieldConfig.name}
                                    render={({ field }) => (
                                        <FormItem className='ai-runcfg__field rfs-run-config__field'>
                                            <FormLabel><span>{fieldConfig.label}</span></FormLabel>
                                            <FormControl>
                                                <Input
                                                    {...field}
                                                    type='number'
                                                    min={fieldConfig.min}
                                                    step={fieldConfig.step}
                                                    data-testid={fieldConfig.testId}
                                                    disabled={loading}
                                                    onChange={event => field.onChange(Number(event.target.value))}
                                                />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                            ))}
                        </div>

                        <p className='rfs-run-config__risk-note'>
                            Trades use the currently connected Deriv account. Confirm it is the intended demo or
                            real account before starting. Take Profit, Stop Loss, and Maximum Trades stop the run;
                            Martingale multiplies stake after a loss and resets after a win.
                        </p>

                        {error && <div className='rfs-run-config__error' role='alert' data-testid='status-rise-fall-error'>{error}</div>}

                        <Button
                            type='submit'
                            disabled={loading || form.formState.isSubmitting}
                            className='ai-runcfg__execute rfs-run-config__submit'
                            data-testid='button-save-run-rise-fall'
                        >
                            {loading ? 'Loading bot…' : 'Save & Run'}
                        </Button>
                    </form>
                </Form>
            </section>
        </div>
    );
}
