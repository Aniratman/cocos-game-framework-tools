import { describe, expect, it } from 'vitest';

import { NamingVerifier } from '../../src/quality/NamingVerifier';

describe('naming entry files', () => {
    it('allows public index and version files', () => {
        const report = new NamingVerifier().verify([
            {
                path: 'modules/ui-flow/index.ts',
                content: 'export const value = 1;',
            },
            {
                path: 'public/version.ts',
                content: 'export const RUNTIME_VERSION = "0.1.0";',
            },
        ]);

        expect(report.ok).toBe(true);
    });
});
