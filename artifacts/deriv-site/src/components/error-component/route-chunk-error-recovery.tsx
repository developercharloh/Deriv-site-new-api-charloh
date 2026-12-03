import { useEffect } from 'react';
import { useRouteError } from 'react-router-dom';
import {
    beginChunkLoadRecovery,
    CHUNK_RELOAD_ATTEMPT_KEY,
    isChunkLoadError,
} from '@/utils/chunk-load-recovery';

export default function RouteChunkErrorRecovery() {
    const error = useRouteError();
    const chunkLoadFailed = isChunkLoadError(error);

    useEffect(() => {
        if (!chunkLoadFailed) return;

        try {
            if (beginChunkLoadRecovery(error, window.sessionStorage, Date.now())) window.location.reload();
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
