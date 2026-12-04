import { botIdFromSignal, getBotPatches } from '../bot-patch';

describe('Even/Odd Strategy 3 Bot #11 handoff', () => {
    it('routes Even/Odd signals to Bot #11 and applies its entry and risk settings', () => {
        expect(botIdFromSignal({ market: 'even_odd', direction: 'ODD' })).toBe('even-odd-scanner');

        const patches = getBotPatches(
            'even-odd-scanner',
            {
                symbol: '1HZ50V',
                symbolLabel: 'Volatility 50 (1s) Index',
                direction: 'ODD',
                entryPoint: 'Digit 7',
                confidence: 100,
                market: 'even_odd',
            },
            0.75,
            12,
            30,
            1.8,
        );

        expect(patches).toContainEqual({ blockId: 'eo_dir_init', textValue: 'ODD' });
        expect(patches).toContainEqual({ blockId: 'eo_ep_init_fixed', numValue: 7 });
        expect(patches).toContainEqual({ blockId: 'Wa]y_n3s-T4*h(bmYz+k', numValue: 0.75 });
        expect(patches).toContainEqual({ blockId: ':Vn+w]Y.(QKzgKKENIfo', numValue: 12 });
        expect(patches).toContainEqual({ blockId: 'Z:R@MLC*=N3%meT)IuPt', numValue: 30 });
        expect(patches).toContainEqual({ blockId: 'eo_s1_b', numValue: 0.8 });
        expect(patches).toContainEqual({ blockId: 'eo_s10_b', numValue: 0.8 });
    });
});

