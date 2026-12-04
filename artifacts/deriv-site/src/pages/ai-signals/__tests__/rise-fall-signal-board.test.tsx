import { fireEvent, render, screen } from '@testing-library/react';
import { RiseFallSignalBoard } from '../rise-fall-signal-board';

jest.mock('@/hooks/useApiBase', () => ({
    useApiBase: () => ({ connectionStatus: 'closed' }),
}));

describe('Rise/Fall strategy selector', () => {
    it('starts on Strategy 1 and switches the board rules to Strategy 2', () => {
        render(
            <RiseFallSignalBoard
                active={false}
                onToggle={jest.fn()}
                maintenanceActive={false}
            />,
        );

        expect(screen.getByRole('heading', { name: 'Rise / Fall · Strategy 1' })).toBeInTheDocument();
        expect(screen.getByTestId('select-rise-fall-strategy')).toHaveValue('1');
        expect(screen.getByText(/HMA 9/)).toBeInTheDocument();

        fireEvent.change(screen.getByTestId('select-rise-fall-strategy'), { target: { value: '2' } });

        expect(screen.getByRole('heading', { name: 'Rise / Fall · Strategy 2' })).toBeInTheDocument();
        expect(screen.getByText(/KST above its signal line by more than 4 points/)).toBeInTheDocument();
        expect(screen.getByText(/Connors RSI above 50/)).toBeInTheDocument();
    });
});
