import React, { useState } from 'react';
import type { EvenOddSignalSelection } from './even-odd-beast-signal-board';
import { EvenOddBeastSignalBoard } from './even-odd-beast-signal-board';
import { EvenOddStrategy2SignalBoard } from './even-odd-strategy-2-signal-board';
import { EvenOddStrategy3SignalBoard } from './even-odd-strategy-3-signal-board';

interface Props {
    active: boolean;
    onToggle: () => void;
    maintenanceActive: boolean;
    onSelectSignal: (selection: EvenOddSignalSelection) => void;
}

export function EvenOddSignalBoard(props: Props) {
    const [strategy, setStrategy] = useState<'1' | '2' | '3'>('1');

    return (
        <div className='eob-strategy-picker'>
            <label className='eob-strategy-picker__field'>
                <span>Even / Odd strategy</span>
                <select
                    value={strategy}
                    onChange={event => {
                        const value = event.target.value;
                        setStrategy(value === '2' || value === '3' ? value : '1');
                    }}
                    aria-label='Choose Even / Odd strategy'
                >
                    <option value='1'>Strategy 1 · Even Odd Beast</option>
                    <option value='2'>Strategy 2 · Bollinger + RSI</option>
                    <option value='3'>Strategy 3 · Digit Frequency</option>
                </select>
            </label>
            {strategy === '1'
                ? <EvenOddBeastSignalBoard {...props} />
                : strategy === '2'
                    ? <EvenOddStrategy2SignalBoard {...props} />
                    : <EvenOddStrategy3SignalBoard {...props} />}
        </div>
    );
}
