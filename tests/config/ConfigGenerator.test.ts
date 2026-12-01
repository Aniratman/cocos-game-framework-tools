import { describe, expect, it } from 'vitest';

import { ConfigManifestGenerator } from '../../src/config/generate/ConfigManifestGenerator';
import { ConfigTypeGenerator } from '../../src/config/generate/ConfigTypeGenerator';
import { TableJsonGenerator } from '../../src/config/generate/TableJsonGenerator';

describe('配置生成器', () => {
    it('按主键稳定排序 JSON 行', () => {
        const json = new TableJsonGenerator().generate([
            { id: 'b', value: 2 },
            { id: 'a', value: 1 },
        ]);

        expect(JSON.parse(json)).toEqual([
            { id: 'a', value: 1 },
            { id: 'b', value: 2 },
        ]);
    });

    it('生成类型和确定性清单', () => {
        const tables = [
            {
                tableKey: 'arpg.combat.Skill',
                rows: [{ id: 'slash', damageRatio: 1.2 }],
                schema: { id: 'string', damageRatio: 'number' },
            },
        ];

        const types = new ConfigTypeGenerator().generate(tables);
        const generator = new ConfigTypeGenerator();
        const tableKeys = generator.generateTableKeys(tables);
        const idTypes = generator.generateIdTypes(tables);
        const registry = generator.generateTableRegistry(tables);
        const firstManifest = new ConfigManifestGenerator().generate(tables);
        const secondManifest = new ConfigManifestGenerator().generate(tables);

        expect(types).toContain('export interface SkillConfig');
        expect(types).toContain('readonly damageRatio: number;');
        expect(tableKeys).toContain("'arpg.combat.Skill'");
        expect(idTypes).toContain('export type SkillId');
        expect(registry).toContain('arpg.combat.Skill');
        expect(registry).toContain('SkillConfig');
        expect(firstManifest).toBe(secondManifest);
    });
});
