import { useEffect } from 'react';
import { useRouteError } from 'react-router-dom';

export const CHUNK_RELOAD_ATTEMPT_KEY = 'deriv-chunk-reload-attempted';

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

export const clearChunkReloadAttempt = (): void => {
    try {
        window.sessionStorage.removeItem(CHUNK_RELOAD_ATTEMPT_KEY);
    } catch {
        // Storage can be unavailable in restricted browser contexts.
    }
};

export default function RouteChunkErrorRecovery() {
    const error = useRouteError();
    const chunkLoadFailed = isChunkLoadError(error);

    useEffect(() => {
        if (!chunkLoadFailed) return;

        try {
            if (window.sessionStorage.getItem(CHUNK_RELOAD_ATTEMPT_KEY) === '1') return;
            window.sessionStorage.setItem(CHUNK_RELOAD_ATTEMPT_KEY, '1');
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
                    if (chunkLoadFailed) clearChunkReloadAttempt();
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
