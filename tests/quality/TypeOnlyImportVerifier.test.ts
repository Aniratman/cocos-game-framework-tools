import { describe, expect, it } from 'vitest';

import { TypeOnlyImportVerifier } from '../../src/quality/TypeOnlyImportVerifier';

describe('Type-only import verifier', () => {
    it('rejects constructing a class imported with import type', () => {
        const report = new TypeOnlyImportVerifier().verify([
            {
                path: 'assets/scripts/Feature.ts',
                content: [
                    "import type { Service } from './Service';",
                    'const service = new Service();',
                ].join('\n'),
            },
        ]);

        expect(report.ok).toBe(false);
        expect(report.issues[0]?.code).toBe('type-only-runtime-use');
        expect(report.issues[0]?.message).toContain('Service');
    });

    it('rejects inline type imports used as runtime values', () => {
        const report = new TypeOnlyImportVerifier().verify([
            {
                path: 'assets/scripts/Feature.ts',
                content: [
                    "import { type Service, build } from './Service';",
                    'build();',
                    'Service.create();',
                ].join('\n'),
            },
        ]);

        expect(report.ok).toBe(false);
        expect(report.issues.map((issue) => issue.message)).toEqual([
            expect.stringContaining('Service'),
        ]);
    });

    it('allows type-only imports used exclusively in type positions', () => {
        const report = new TypeOnlyImportVerifier().verify([
            {
                path: 'assets/scripts/Feature.ts',
                content: [
                    "import type { Service } from './Service';",
                    'interface Options { readonly service: Service; }',
                    'function create(service: Service): Service { return service; }',
                ].join('\n'),
            },
        ]);

        expect(report.ok).toBe(true);
    });

    it('rejects value re-exports of type-only class imports', () => {
        const report = new TypeOnlyImportVerifier().verify([
            {
                path: 'assets/scripts/index.ts',
                content: ["import type { Service } from './Service';", 'export { Service };'].join(
                    '\n',
                ),
            },
        ]);

        expect(report.ok).toBe(false);
        expect(report.issues[0]?.code).toBe('type-only-runtime-use');
    });
});
