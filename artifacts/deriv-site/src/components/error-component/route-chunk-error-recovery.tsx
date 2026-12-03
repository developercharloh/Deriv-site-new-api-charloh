import { useEffect } from 'react';
import { useRouteError } from 'react-router-dom';

export const CHUNK_RELOAD_ATTEMPT_KEY = 'deriv-chunk-reload-attempted';
export const CHUNK_RELOAD_COOLDOWN_MS = 60_000;

export const isChunkLoadError = (error: unknown): boolean => {
    const message = error instanceof Error
        ? `${error.name}: ${error.message}`
        : typeof error === 'string'
            ? error
            : '';

    return /loading (?:css )?chunk .* failed|chunkloaderror|failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module/i.test(
        message,
    );
};

export const canAutoReloadChunkFailure = (lastAttemptAt: string | null, now: number): boolean => {
    const lastAttempt = lastAttemptAt === null ? Number.NaN : Number(lastAttemptAt);
    return !Number.isFinite(lastAttempt) || now - lastAttempt >= CHUNK_RELOAD_COOLDOWN_MS;
};

export default function RouteChunkErrorRecovery() {
    const error = useRouteError();
    const chunkLoadFailed = isChunkLoadError(error);

    useEffect(() => {
        if (!chunkLoadFailed) return;

        try {
            const lastAttempt = window.sessionStorage.getItem(CHUNK_RELOAD_ATTEMPT_KEY);
            if (!canAutoReloadChunkFailure(lastAttempt, Date.now())) return;
            window.sessionStorage.setItem(CHUNK_RELOAD_ATTEMPT_KEY, String(Date.now()));
            window.location.reload();
        } catch {
            // Keep the manual refresh action available if storage is blocked.
        }
    }, [chunkLoadFailed]);

    return (
        <main
            role='alert'
            style={{
                alignItems: 'center',
                background: '#fff',
                color: '#202124',
                display: 'flex',
                flexDirection: 'column',
                fontFamily: 'Arial, sans-serif',
                gap: 12,
                justifyContent: 'center',
                minHeight: '100vh',
                padding: 24,
                textAlign: 'center',
            }}
        >
            <h1 style={{ fontSize: 22, margin: 0 }}>This page could not be loaded</h1>
            <p style={{ margin: 0 }}>
                {chunkLoadFailed
                    ? 'The app is refreshing to load the latest files.'
                    : 'Refresh the page to try again.'}
            </p>
            <button
                type='button'
                onClick={() => {
                    if (chunkLoadFailed) {
                        try {
                            window.sessionStorage.removeItem(CHUNK_RELOAD_ATTEMPT_KEY);
                        } catch {
                            // The page can still be refreshed when storage is blocked.
                        }
                    }
                    window.location.reload();
                }}
                style={{
                    background: '#ff444f',
                    border: 0,
                    borderRadius: 6,
                    color: '#fff',
                    cursor: 'pointer',
                    fontSize: 16,
                    padding: '12px 20px',
                }}
            >
                Refresh
            </button>
        </main>
    );
}
