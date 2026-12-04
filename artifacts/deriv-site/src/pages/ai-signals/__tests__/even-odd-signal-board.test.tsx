import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { EvenOddSignalBoard } from '../even-odd-signal-board';

jest.mock('@/hooks/useApiBase', () => ({
    useApiBase: () => ({ connectionStatus: 'closed' }),
}));

describe('Even/Odd strategy picker', () => {
    it('keeps Strategy 1 as the default and opens the separate Strategy 2 scanner', () => {
        render(
            <EvenOddSignalBoard
                active={false}
                onToggle={jest.fn()}
                maintenanceActive={false}
                onSelectSignal={jest.fn()}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Even / Odd Setups' })).toBeInTheDocument();
        fireEvent.change(screen.getByRole('combobox', { name: 'Choose Even / Odd strategy' }), {
            target: { value: '2' },
        });

        expect(screen.getByRole('heading', { name: 'Even / Odd Strategy 2' })).toBeInTheDocument();
        expect(screen.getByText(/OOE\/EEO patterns/)).toBeInTheDocument();
    });
});
