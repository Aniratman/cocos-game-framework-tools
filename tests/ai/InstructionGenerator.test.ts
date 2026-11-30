import { describe, expect, it } from 'vitest';

import { InstructionGenerator } from '../../src/ai/InstructionGenerator';

describe('AI 指令生成', () => {
    it('三个入口包含同一组核心约束', () => {
        const targets = new InstructionGenerator().generate();
        const entries = targets.filter((target) =>
            ['AGENTS.md', 'CLAUDE.md', '.cursor/rules/ProjectRules.mdc'].includes(target.path),
        );

        expect(entries).toHaveLength(3);
        for (const entry of entries) {
            expect(entry.content).toContain('禁止 any');
            expect(entry.content).toContain('4 个空格');
            expect(entry.content).toContain('ESLint');
            expect(entry.content).toContain('npm run lint');
            expect(entry.content).toContain('import map');
            expect(entry.content).toContain('npm workspace');
            expect(entry.content).toContain('Excel 是唯一玩法数据源');
            expect(entry.content).toContain('只依赖公开端口');
        }
    });
});
