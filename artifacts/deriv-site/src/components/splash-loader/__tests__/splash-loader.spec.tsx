import { act, render, screen } from '@testing-library/react';
import SplashLoader from '../splash-loader';

describe('SplashLoader', () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('uses the optimized logo and releases the page in under two seconds', () => {
        const onDone = jest.fn();
        render(<SplashLoader onDone={onDone} />);

        expect(screen.getByAltText('Trader CharlohFX')).toHaveAttribute('src', '/logo-splash.webp');

        act(() => {
            jest.advanceTimersByTime(1949);
        });
        expect(onDone).not.toHaveBeenCalled();

        act(() => {
            jest.advanceTimersByTime(1);
        });
        expect(onDone).toHaveBeenCalledTimes(1);
    });
});
