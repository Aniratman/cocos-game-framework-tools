import { describe, expect, it } from 'vitest';

import { CommitMessageVerifier } from '../../src/git/CommitMessageVerifier';

describe('提交信息校验', () => {
    it('接受 Conventional Commits 并拒绝模糊摘要', () => {
        const verifier = new CommitMessageVerifier(['kernel', 'config']);

        expect(verifier.validate('feat(kernel): add contracts').ok).toBe(true);
        expect(verifier.validate('wip(kernel): update').ok).toBe(false);
        expect(verifier.validate('feat(unknown): add thing').ok).toBe(false);
        expect(verifier.validate('fix: changes').ok).toBe(false);
    });
});
