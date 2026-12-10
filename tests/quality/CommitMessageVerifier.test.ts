import { describe, expect, it } from 'vitest';

import { CommitMessageVerifier } from '../../src/git/CommitMessageVerifier';

describe('提交信息校验', () => {
    it('接受 Conventional Commits 并拒绝模糊摘要', () => {
        const verifier = new CommitMessageVerifier(['kernel', 'config']);

        expect(verifier.validate('feat(kernel): add contracts').ok).toBe(true);
        expect(verifier.validate('wip(kernel): update').ok).toBe(false);
        expect(verifier.validate('feat(unknown): add thing').ok).toBe(false);
        expect(verifier.validate('fix: changes').ok).toBe(false);
        expect(verifier.validate('fix:   ').ok).toBe(false);
    });

    it('validates the optional Chinese body and allows Git trailers', () => {
        const verifier = new CommitMessageVerifier(['kernel']);

        expect(verifier.validate('fix(kernel): clear tasks\n\n销毁时取消待完成任务。').ok).toBe(
            true,
        );
        expect(
            verifier.validate('fix(kernel): clear tasks\n\nCancel all remaining tasks.'),
        ).toEqual({
            ok: false,
            code: 'body-must-be-chinese',
        });
        expect(
            verifier.validate('fix: clear tasks\n\nSigned-off-by: Example <example@example.com>')
                .ok,
        ).toBe(true);
    });
});
