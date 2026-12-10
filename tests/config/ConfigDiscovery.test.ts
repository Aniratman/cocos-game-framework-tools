import { describe, expect, it } from 'vitest';

import { BundleMap } from '../../src/config/discover/BundleMap';

describe('Bundle 映射', () => {
    it('按最具体路径选择配置分包', () => {
        const map = new BundleMap({
            rules: [
                { match: 'shared/**', bundle: 'config-common', phase: 'boot' },
                { match: 'arpg/**', bundle: 'config-arpg', phase: 'run' },
            ],
        });

        expect(map.resolve('arpg/combat')).toEqual({
            bundle: 'config-arpg',
            phase: 'run',
        });
    });
});
