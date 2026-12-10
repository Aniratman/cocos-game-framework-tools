import { describe, expect, it } from 'vitest';

import { ArchitectureVerifier } from '../../src/quality/ArchitectureVerifier';

describe('architecture verifier', () => {
    it('resolves relative imports and aliases to find deep imports and runtime cycles', () => {
        const modules = 'assets/scripts/framework/modules';
        const report = new ArchitectureVerifier().verify(
            [
                {
                    path: `${modules}/first/index.ts`,
                    content: "export { second } from '@framework/input';",
                },
                {
                    path: `${modules}/second/index.ts`,
                    content: "export { first as second } from '../first/Private';",
                },
                {
                    path: `${modules}/first/Private.ts`,
                    content: "export { second as first } from '../second';",
                },
            ],
            { '@framework/input': `./${modules}/second/index.ts` },
        );

        expect(report.issues.map((issue) => issue.code)).toEqual(
            expect.arrayContaining(['deep-module-import', 'runtime-import-cycle']),
        );
    });

    it('does not report cycles through type-only imports', () => {
        const report = new ArchitectureVerifier().verify([
            { path: 'a.ts', content: "import { type B } from './b'; export type A = B;" },
            { path: 'b.ts', content: "export { type A as B } from './a';" },
        ]);

        expect(report.ok).toBe(true);
    });

    it('rejects framework deep imports and domain Cocos dependencies', () => {
        const dbUrl = ['db:', '//assets/x'].join('');
        const deepModule = ['@framework', 'modules', 'guide'].join('/');
        const report = new ArchitectureVerifier().verify([
            {
                path: 'assets/scripts/features/arpg/domain/Bad.ts',
                content: `import { Node } from 'cc';\nimport '${dbUrl}';`,
            },
            {
                path: 'assets/scripts/features/arpg/application/Bad.ts',
                content: `import { GuideService } from '${deepModule}';`,
            },
        ]);

        expect(report.ok).toBe(false);
        expect(report.issues.map((issue) => issue.code)).toEqual(
            expect.arrayContaining(['domain-cocos-import', 'db-import', 'deep-module-import']),
        );
    });

    it('allows wx access only in the adapter boundary', () => {
        const report = new ArchitectureVerifier().verify([
            {
                path: 'assets/scripts/framework/adapters/platform/wechat/WechatPlatformService.ts',
                content: 'scope.wx.onShow();',
            },
            {
                path: 'assets/scripts/project/Bad.ts',
                content: 'wx.onShow();',
            },
        ]);

        expect(report.issues.map((issue) => issue.code)).toEqual(['direct-wechat-access']);
    });

    it('allows tt access only in the ByteDance adapter boundary', () => {
        const report = new ArchitectureVerifier().verify([
            {
                path: 'assets/scripts/framework/adapters/platform/bytedance/ByteDancePlatformService.ts',
                content: 'scope.tt.onShow();',
            },
            {
                path: 'assets/scripts/project/Bad.ts',
                content: 'tt.onShow();',
            },
        ]);

        expect(report.issues.map((issue) => issue.code)).toEqual(['direct-bytedance-access']);
    });
});

it.each(['arpg', 'match3', 'idle'])(
    'enforces the Creator boundary for %s domain code',
    (feature) => {
        const report = new ArchitectureVerifier().verify([
            { path: `assets/scripts/features/${feature}/domain/Rules.ts`, content: "import 'cc';" },
            {
                path: `assets/scripts/features/${feature}/runtime/Scene.ts`,
                content: "import { Node } from 'cc';",
            },
        ]);
        expect(report.issues.map(({ code, path }) => [code, path])).toEqual([
            ['domain-cocos-import', `assets/scripts/features/${feature}/domain/Rules.ts`],
        ]);
    },
);

it('rejects domain imports of platform adapters resolved through paths or aliases', () => {
    const domain = 'assets/scripts/features/idle/domain/Rules.ts';
    const adapter = 'assets/scripts/framework/adapters/cocos/index.ts';
    const report = new ArchitectureVerifier().verify(
        [
            { path: domain, content: "import type { Loader } from '@project/adapter';" },
            { path: adapter, content: 'export interface Loader {}' },
        ],
        { '@project/adapter': adapter },
    );
    expect(report.issues.map(({ code, path }) => [code, path])).toEqual([
        ['domain-cocos-import', domain],
    ]);
});
