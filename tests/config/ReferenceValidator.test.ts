import { describe, expect, it } from 'vitest';

import { ReferenceValidator } from '../../src/config/validate/ReferenceValidator';

describe('引用校验', () => {
    it('拒绝缺失的跨文件夹引用', () => {
        const report = new ReferenceValidator().validate([
            {
                tableKey: 'arpg.combat.Skill',
                rows: [{ id: 'slash', buffId: 'missing' }],
                schema: { buffId: 'ref:arpg.combat.Buff' },
            },
            {
                tableKey: 'arpg.combat.Buff',
                rows: [{ id: 'burn' }],
                schema: {},
            },
        ]);

        expect(report.ok).toBe(false);
        expect(report.issues[0]?.code).toBe('missing-reference');
    });
});
