import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { DERIV_CONTINUOUS_VOLATILITIES } from '@/utils/deriv-volatilities';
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

    it('opens Strategy 3 and ranks every continuous market while paused', () => {
        render(
            <EvenOddSignalBoard
                active={false}
                onToggle={jest.fn()}
                maintenanceActive={false}
                onSelectSignal={jest.fn()}
            />,
        );

        fireEvent.change(screen.getByRole('combobox', { name: 'Choose Even / Odd strategy' }), {
            target: { value: '3' },
        });

        expect(screen.getByRole('heading', { name: 'Even / Odd Strategy 3' })).toBeInTheDocument();
        expect(screen.getByLabelText('Markets ranked from best to weakest')).toBeInTheDocument();
        for (const symbol of DERIV_CONTINUOUS_VOLATILITIES) {
            expect(screen.getByTestId(`strategy3-market-${symbol.code}`)).toBeInTheDocument();
        }
        expect(screen.getByTestId('strategy3-no-qualified-market')).toBeInTheDocument();
    });

    it('opens Strategy 4 with its indicator rules while paused', () => {
        render(
            <EvenOddSignalBoard
                active={false}
                onToggle={jest.fn()}
                maintenanceActive={false}
                onSelectSignal={jest.fn()}
            />,
        );

        fireEvent.change(screen.getByRole('combobox', { name: 'Choose Even / Odd strategy' }), {
            target: { value: '4' },
        });

        expect(screen.getByRole('heading', { name: 'Even / Odd Strategy 4' })).toBeInTheDocument();
        expect(screen.getByText(/DEMA 9 must overlap the forming candle/)).toBeInTheDocument();
        expect(screen.getByText(/Mass Index measures range expansion/)).toBeInTheDocument();
        for (const symbol of DERIV_CONTINUOUS_VOLATILITIES) {
            expect(screen.getByTestId(`strategy4-market-${symbol.code}`)).toBeInTheDocument();
            expect(screen.getByTestId(`strategy4-run-${symbol.code}`)).toBeDisabled();
        }
    });
});
