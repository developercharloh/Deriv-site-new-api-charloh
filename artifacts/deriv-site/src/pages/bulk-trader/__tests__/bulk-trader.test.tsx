import React from 'react';
import { render, screen } from '@testing-library/react';
import BulkTrader from '../index';

describe('Bulk Trader placeholder', () => {
    it('shows a coming-soon message', () => {
        render(<BulkTrader />);

        expect(screen.getByTestId('bulk-trader-coming-soon')).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Bulk Trader' })).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('Coming soon');
    });
});
