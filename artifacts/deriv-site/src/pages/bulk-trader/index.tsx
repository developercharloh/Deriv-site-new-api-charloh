import React from 'react';
import { Localize } from '@deriv-com/translations';
import './bulk-trader.scss';

const BulkTrader = () => (
    <section
        className='bulk-trader-coming-soon'
        aria-labelledby='bulk-trader-title'
        data-testid='bulk-trader-coming-soon'
    >
        <div className='bulk-trader-coming-soon__card'>
            <span className='bulk-trader-coming-soon__badge' role='status'>
                <Localize i18n_default_text='Coming soon' />
            </span>
            <h1 id='bulk-trader-title' className='bulk-trader-coming-soon__title'>
                <Localize i18n_default_text='Bulk Trader' />
            </h1>
            <p className='bulk-trader-coming-soon__copy'>
                <Localize i18n_default_text='Bulk Trader is in development. Check back soon.' />
            </p>
        </div>
    </section>
);

export default BulkTrader;
