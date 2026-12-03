export const CHUNK_RELOAD_ATTEMPT_KEY = 'deriv-chunk-reload-attempted';
export const CHUNK_RELOAD_COOLDOWN_MS = 60_000;

export const isChunkLoadError = (error: unknown): boolean => {
    const message = error instanceof Error
        ? `${error.name}: ${error.message}`
        : typeof error === 'string'
            ? error
            : typeof error === 'object' && error !== null && 'message' in error &&
              typeof error.message === 'string'
                ? error.message
                : '';

    return /loading (?:css )?chunk .* failed|chunkloaderror|failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module/i.test(
        message,
    );
};

export const canAutoReloadChunkFailure = (lastAttemptAt: string | null, now: number): boolean => {
    const lastAttempt = lastAttemptAt === null ? Number.NaN : Number(lastAttemptAt);
    return !Number.isFinite(lastAttempt) || now - lastAttempt >= CHUNK_RELOAD_COOLDOWN_MS;
};

export const beginChunkLoadRecovery = (
    error: unknown,
    storage: Pick<Storage, 'getItem' | 'setItem'>,
    now: number,
): boolean => {
    if (!isChunkLoadError(error)) return false;

    try {
        if (!canAutoReloadChunkFailure(storage.getItem(CHUNK_RELOAD_ATTEMPT_KEY), now)) return false;
        storage.setItem(CHUNK_RELOAD_ATTEMPT_KEY, String(now));
        return true;
    } catch {
        return false;
    }
};
