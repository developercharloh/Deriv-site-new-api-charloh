import {
    beginChunkLoadRecovery,
    canAutoReloadChunkFailure,
    CHUNK_RELOAD_ATTEMPT_KEY,
    CHUNK_RELOAD_COOLDOWN_MS,
    isChunkLoadError,
} from '@/utils/chunk-load-recovery';

describe('route chunk load recovery', () => {
    it('recognizes failed async CSS chunks', () => {
        expect(isChunkLoadError(new Error(
            'Loading CSS chunk 999 failed. (https://www.smart-fx-tool.site/static/css/async/999.eef378a.css)',
        ))).toBe(true);
    });

    it('recognizes JavaScript dynamic-import failures', () => {
        expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module'))).toBe(true);
        expect(isChunkLoadError({ message: 'Loading chunk 42 failed' })).toBe(true);
    });

    it('does not classify unrelated route errors as stale chunks', () => {
        expect(isChunkLoadError(new Error('Not found'))).toBe(false);
        expect(isChunkLoadError('Importing a module script failed')).toBe(true);
    });

    it('allows one retry after a cooldown without creating a reload loop', () => {
        const attemptedAt = 100_000;
        expect(canAutoReloadChunkFailure(String(attemptedAt), attemptedAt + 1)).toBe(false);
        expect(canAutoReloadChunkFailure(
            String(attemptedAt),
            attemptedAt + CHUNK_RELOAD_COOLDOWN_MS,
        )).toBe(true);
        expect(canAutoReloadChunkFailure(null, attemptedAt)).toBe(true);
    });

    it('records a reload attempt only for a chunk failure and respects the cooldown', () => {
        const values = new Map<string, string>();
        const storage = {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => values.set(key, value),
        };

        expect(beginChunkLoadRecovery(new Error('Loading CSS chunk 999 failed'), storage, 10_000)).toBe(true);
        expect(values.get(CHUNK_RELOAD_ATTEMPT_KEY)).toBe('10000');
        expect(beginChunkLoadRecovery(new Error('Loading chunk 4 failed'), storage, 10_500)).toBe(false);
        expect(beginChunkLoadRecovery(new Error('Not found'), storage, 70_000)).toBe(false);
    });
});
