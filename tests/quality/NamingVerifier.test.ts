import { describe, expect, it } from 'vitest';

import { NamingVerifier } from '../../src/quality/NamingVerifier';

describe('命名校验', () => {
    it('拒绝类型前缀和错误文件名', () => {
        const report = new NamingVerifier().verify([
            {
                path: 'ICombat.ts',
                content: 'export interface ICombat {}',
            },
            {
                path: 'combat-service.ts',
                content: 'export class CombatService {}',
            },
        ]);

        expect(report.ok).toBe(false);
        expect(report.issues.map((issue) => issue.code)).toContain('type-prefix');
        expect(report.issues.map((issue) => issue.code)).toContain('file-name');
    });
});
