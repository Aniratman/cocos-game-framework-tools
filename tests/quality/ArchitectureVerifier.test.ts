import { describe, expect, it } from 'vitest';

import { ArchitectureVerifier } from '../../src/quality/ArchitectureVerifier';

describe('architecture verifier', () => {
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
                path: 'assets/scripts/framework/adapters/wechat/WechatPlatformService.ts',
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
                path: 'assets/scripts/framework/adapters/bytedance/ByteDancePlatformService.ts',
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
