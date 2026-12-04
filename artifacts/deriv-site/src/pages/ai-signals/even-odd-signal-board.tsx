import React, { useState } from 'react';
import type { EvenOddSignalSelection } from './even-odd-beast-signal-board';
import { EvenOddBeastSignalBoard } from './even-odd-beast-signal-board';
import { EvenOddStrategy2SignalBoard } from './even-odd-strategy-2-signal-board';

interface Props {
    active: boolean;
    onToggle: () => void;
    maintenanceActive: boolean;
    onSelectSignal: (selection: EvenOddSignalSelection) => void;
}

export function EvenOddSignalBoard(props: Props) {
    const [strategy, setStrategy] = useState<'1' | '2'>('1');

    return (
        <div className='eob-strategy-picker'>
            <label className='eob-strategy-picker__field'>
                <span>Even / Odd strategy</span>
                <select
                    value={strategy}
                    onChange={event => setStrategy(event.target.value === '2' ? '2' : '1')}
                    aria-label='Choose Even / Odd strategy'
                >
                    <option value='1'>Strategy 1 · Even Odd Beast</option>
                    <option value='2'>Strategy 2 · Bollinger + RSI</option>
                </select>
            </label>
            {strategy === '1'
                ? <EvenOddBeastSignalBoard {...props} />
                : <EvenOddStrategy2SignalBoard {...props} />}
        </div>
    );
}
