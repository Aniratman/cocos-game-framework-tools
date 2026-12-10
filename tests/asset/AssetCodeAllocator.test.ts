import { describe, expect, it } from 'vitest';

import { AssetCodeAllocator } from '../../src/asset/AssetCodeAllocator';
import { AssetCodeRegistry } from '../../src/asset/AssetCodeRegistry';

describe('资产编号分配', () => {
    it('保留旧编号并为新资产分配下一个序列号', () => {
        const registry = AssetCodeRegistry.fromJson({
            version: 1,
            assets: [
                {
                    key: 'currency.gold',
                    code: 0x12280001,
                    status: 'active',
                },
            ],
        });

        const result = new AssetCodeAllocator().allocate(registry, [
            { key: 'currency.gold', domain: 2, kind: 10 },
            { key: 'currency.gem', domain: 2, kind: 10 },
        ]);

        expect(result.codes.get('currency.gold')).toBe(0x12280001);
        expect(result.codes.get('currency.gem')).toBe(0x12280002);
    });

    it('拒绝复用已退役编号', () => {
        const registry = AssetCodeRegistry.fromJson({
            version: 1,
            assets: [
                {
                    key: 'old.asset',
                    code: 0x12280001,
                    status: 'retired',
                },
            ],
        });

        const result = new AssetCodeAllocator().allocate(registry, [
            { key: 'currency.new', domain: 2, kind: 10 },
        ]);

        expect(result.codes.get('currency.new')).toBe(0x12280002);
    });
});
