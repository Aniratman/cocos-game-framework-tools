import { describe, expect, it } from 'vitest';

import { checkBundleBudget } from '../../src/bundle/BundleBudget';

describe('Bundle 预算', () => {
    it('主包超预算时失败', () => {
        const report = checkBundleBudget(
            {
                main: 4 * 1024 * 1024,
                subpackages: new Map(),
                duplicates: [],
            },
            3.6 * 1024 * 1024,
        );

        expect(report.ok).toBe(false);
        expect(report.issues[0]?.code).toBe('main-package-over-budget');
    });
});
