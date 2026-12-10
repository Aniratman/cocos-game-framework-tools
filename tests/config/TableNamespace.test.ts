import { describe, expect, it } from 'vitest';

import { parseTableNamespace } from '../../src/config/discover/TableNamespace';

describe('配表命名空间', () => {
    it('从文件夹和 Sheet 生成稳定表键', () => {
        expect(parseTableNamespace('arpg/combat/Skill.xlsx', 'Skill')).toEqual({
            namespace: 'arpg.combat',
            sheetName: 'Skill',
            tableKey: 'arpg.combat.Skill',
            sourcePath: 'arpg/combat/Skill.xlsx',
            outputPath: 'arpg/combat/Skill.json',
        });
    });

    it('支持 Windows 分隔符并拒绝目录逃逸', () => {
        expect(parseTableNamespace('arpg\\combat\\Skill.xlsx', 'Skill').tableKey).toBe(
            'arpg.combat.Skill',
        );
        expect(() => parseTableNamespace('../outside.xlsx', 'Skill')).toThrow();
        expect(() => parseTableNamespace('my.mode/combat/Skill.xlsx', 'Skill')).toThrow(/my\.mode/);
    });
});
