import { fireEvent, render, screen } from '@testing-library/react';
import { useStore } from '@/hooks/useStore';
import Cards from '../cards';
import { DBOT_TABS } from '@/constants/bot-contents';

jest.mock('@/hooks/useStore', () => ({
    useStore: jest.fn(),
}));

jest.mock('../bot-list/dashboard-bot-list', () => () => null);

const mockUseStore = useStore as jest.Mock;

describe('Dashboard action cards', () => {
    const toggleLoadModal = jest.fn();
    const setActiveTabIndex = jest.fn();
    const setActiveTab = jest.fn();
    const setFormVisibility = jest.fn();

    beforeEach(() => {
        jest.clearAllMocks();
        mockUseStore.mockReturnValue({
            dashboard: { setActiveTab },
            load_modal: { toggleLoadModal, setActiveTabIndex },
            quick_strategy: { setFormVisibility },
        });
    });

    it('shows the four actions in the requested order', () => {
        render(<Cards has_dashboard_strategies is_mobile />);

        expect(screen.getAllByRole('button').map(button => button.id)).toEqual([
            'my-computer',
            'free-bots',
            'bot-builder',
            'quick-strategy',
        ]);
    });

    it('opens the local bot importer from My computer', () => {
        render(<Cards has_dashboard_strategies is_mobile />);
        fireEvent.click(screen.getByRole('button', { name: 'My computer' }));

        expect(toggleLoadModal).toHaveBeenCalledTimes(1);
        expect(setActiveTabIndex).toHaveBeenCalledWith(0);
        expect(setActiveTab).toHaveBeenCalledWith(DBOT_TABS.BOT_BUILDER);
    });

    it('opens the desktop local-import tab from My computer', () => {
        render(<Cards has_dashboard_strategies={false} is_mobile={false} />);
        fireEvent.click(screen.getByRole('button', { name: 'My computer' }));

        expect(toggleLoadModal).toHaveBeenCalledTimes(1);
        expect(setActiveTabIndex).toHaveBeenCalledWith(1);
        expect(setActiveTab).toHaveBeenCalledWith(DBOT_TABS.BOT_BUILDER);
    });

    it('opens the Free Bots tab', () => {
        render(<Cards has_dashboard_strategies is_mobile />);
        fireEvent.click(screen.getByRole('button', { name: 'Free Bots' }));

        expect(setActiveTab).toHaveBeenCalledWith(DBOT_TABS.FREE_BOTS);
    });

    it('opens Bot Builder', () => {
        render(<Cards has_dashboard_strategies is_mobile />);
        fireEvent.click(screen.getByRole('button', { name: 'Bot Builder' }));

        expect(setActiveTab).toHaveBeenCalledWith(DBOT_TABS.BOT_BUILDER);
    });

    it('opens the Quick strategy form in Bot Builder', () => {
        render(<Cards has_dashboard_strategies is_mobile />);
        fireEvent.click(screen.getByRole('button', { name: 'Quick strategy' }));

        expect(setActiveTab).toHaveBeenCalledWith(DBOT_TABS.BOT_BUILDER);
        expect(setFormVisibility).toHaveBeenCalledWith(true);
    });
});
