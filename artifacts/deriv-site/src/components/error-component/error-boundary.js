import React from 'react';
import PropTypes from 'prop-types';
import ErrorComponent from './index';
import { beginChunkLoadRecovery } from '@/utils/chunk-load-recovery';

class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false };
    }

    componentDidCatch = (error, info) => {
        if (window.TrackJS) window.TrackJS.console.log(this.props.root_store);
        console.error('[AppErrorBoundary] Caught render error:', error, info?.componentStack);

        try {
            if (beginChunkLoadRecovery(error, window.sessionStorage, Date.now())) {
                window.location.reload();
                return;
            }
        } catch {
            // Keep the existing fallback available if browser storage is blocked.
        }

        this.setState({
            hasError: true,
            error,
            info,
        });
    };
    render = () => (this.state.hasError ? <ErrorComponent should_show_refresh={true} /> : this.props.children);
}

ErrorBoundary.propTypes = {
    root_store: PropTypes.object,
    children: PropTypes.oneOfType([PropTypes.string, PropTypes.arrayOf(PropTypes.node), PropTypes.node]),
};

export default ErrorBoundary;
