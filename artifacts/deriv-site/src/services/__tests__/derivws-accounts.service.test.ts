import { DerivWSAccountsService, type DerivAccount } from '../derivws-accounts.service';

const demoAccount: DerivAccount = {
    account_id: 'VRTC123',
    account_type: 'demo',
    balance: '10000',
    currency: 'USD',
    group: 'wallet',
    status: 'active',
};

const realAccount: DerivAccount = {
    account_id: 'CR456',
    account_type: 'real',
    balance: '3.04',
    currency: 'USD',
    group: 'wallet',
    status: 'active',
};

describe('DerivWSAccountsService account selection', () => {
    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        DerivWSAccountsService.clearCache();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('uses the persisted preferred real account instead of the demo account', async () => {
        sessionStorage.setItem('deriv_accounts', JSON.stringify([demoAccount, realAccount]));
        localStorage.setItem('active_loginid', demoAccount.account_id);
        localStorage.setItem('preferred_loginid', realAccount.account_id);
        const fetchOtp = jest
            .spyOn(DerivWSAccountsService, 'fetchOTPWebSocketURL')
            .mockResolvedValue('wss://example.test/real');

        const url = await DerivWSAccountsService.getAuthenticatedWebSocketURL('oauth-token');

        expect(url).toBe('wss://example.test/real');
        expect(fetchOtp).toHaveBeenCalledWith('oauth-token', realAccount.account_id);
        expect(localStorage.getItem('active_loginid')).toBe(realAccount.account_id);
    });

    it('refreshes a stale account list before connecting to the preferred account', async () => {
        sessionStorage.setItem('deriv_accounts', JSON.stringify([demoAccount]));
        localStorage.setItem('preferred_loginid', realAccount.account_id);
        const refreshAccounts = jest
            .spyOn(DerivWSAccountsService, 'fetchAccountsList')
            .mockResolvedValue([demoAccount, realAccount]);
        const fetchOtp = jest
            .spyOn(DerivWSAccountsService, 'fetchOTPWebSocketURL')
            .mockResolvedValue('wss://example.test/real');

        await DerivWSAccountsService.getAuthenticatedWebSocketURL('oauth-token');

        expect(refreshAccounts).toHaveBeenCalledWith('oauth-token');
        expect(fetchOtp).toHaveBeenCalledWith('oauth-token', realAccount.account_id);
    });

    it('does not silently fall back to demo when the preferred account is unavailable', async () => {
        sessionStorage.setItem('deriv_accounts', JSON.stringify([demoAccount]));
        localStorage.setItem('preferred_loginid', realAccount.account_id);
        jest.spyOn(DerivWSAccountsService, 'fetchAccountsList').mockResolvedValue([demoAccount]);
        const fetchOtp = jest.spyOn(DerivWSAccountsService, 'fetchOTPWebSocketURL');
        jest.spyOn(console, 'error').mockImplementation(() => undefined);

        await expect(DerivWSAccountsService.getAuthenticatedWebSocketURL('oauth-token')).rejects.toThrow(
            'Selected Deriv account CR456 is no longer available'
        );
        expect(fetchOtp).not.toHaveBeenCalled();
    });
});
