import { isChunkLoadError } from '../route-chunk-error-recovery';

describe('route chunk load recovery', () => {
    it('recognizes failed async CSS chunks', () => {
        expect(isChunkLoadError(new Error(
            'Loading CSS chunk 999 failed. (https://www.smart-fx-tool.site/static/css/async/999.eef378a.css)',
        ))).toBe(true);
    });

    it('recognizes JavaScript dynamic-import failures', () => {
        expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module'))).toBe(true);
        expect(isChunkLoadError({ message: 'Loading chunk 42 failed' })).toBe(false);
    });

    it('does not classify unrelated route errors as stale chunks', () => {
        expect(isChunkLoadError(new Error('Not found'))).toBe(false);
        expect(isChunkLoadError('Importing a module script failed')).toBe(true);
    });
});
