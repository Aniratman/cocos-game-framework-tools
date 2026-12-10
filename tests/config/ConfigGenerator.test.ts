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
                descriptions: {
                    id: '技能 ID',
                    damageRatio: '伤害倍率',
                },
            },
        ];

        const types = new ConfigTypeGenerator().generate(tables);
        const generator = new ConfigTypeGenerator();
        const registry = generator.generateTableRegistry(tables);
        const firstManifest = new ConfigManifestGenerator().generate(tables);
        const secondManifest = new ConfigManifestGenerator().generate(tables);

        expect(types).toContain('export declare namespace Arpg.Combat {');
        expect(types).toContain('export interface SkillConfig');
        expect(types).toContain('        /** 伤害倍率 */\n        readonly damageRatio: number;');
        expect(types).toContain('readonly damageRatio: number;');
        expect(registry).toContain('arpg.combat.Skill');
        expect(registry).toContain('export type ConfigTableKey = keyof ConfigTableRegistry');
        expect(registry).toContain('Config.Arpg.Combat.SkillConfig');
        expect(firstManifest).toBe(secondManifest);
    });

    it('从集中枚举和嵌套对象 Schema 生成类型', () => {
        const tables = [
            {
                tableKey: 'arpg.example.Config',
                rows: [
                    {
                        id: 'config.a',
                        payload: {
                            mode: 'self',
                            nested: {
                                count: 1,
                            },
                        },
                    },
                ],
                schema: {
                    id: 'string',
                    payload: 'object',
                },
            },
        ];
        const schemas = {
            'arpg.example.Config': {
                fields: {
                    payload: {
                        required: ['mode', 'nested'],
                        properties: {
                            mode: {
                                type: 'enum:SkillShape',
                            },
                            nested: {
                                type: 'object',
                                required: ['count'],
                                properties: {
                                    count: {
                                        type: 'number',
                                        min: 0,
                                    },
                                },
                            },
                        },
                    },
                },
            },
        };
        const enums = {
            SkillShape: {
                name: 'SkillShape',
                comment: 'Skill shape',
                members: [
                    { key: 'Self', value: 'self', comment: '' },
                    { key: 'Arc', value: 'arc', comment: '' },
                ],
            },
        };

        const types = new ConfigTypeGenerator().generate(tables, schemas, enums);

        expect(types).toContain("import type * as $Enums from './ConfigEnums';");
        expect(types).toContain('readonly payload: Readonly<');
        expect(types).toContain('readonly mode: $Enums.SkillShape;');
        expect(types).toContain('readonly nested: Readonly<');
        expect(types).toContain('readonly count: number;');
    });

    it('generates array types for top-level and nested enum references', () => {
        const tables = [
            {
                tableKey: 'arpg.example.Config',
                rows: [
                    {
                        id: 'config.a',
                        shapes: ['self', 'arc'],
                        payload: {
                            shapes: ['self', 'arc'],
                        },
                    },
                ],
                schema: {
                    id: 'string',
                    shapes: 'enum:SkillShape[]',
                    payload: 'object',
                },
            },
        ];
        const schemas = {
            'arpg.example.Config': {
                fields: {
                    shapes: {
                        type: 'enum:SkillShape[]',
                    },
                    payload: {
                        type: 'object',
                        properties: {
                            shapes: {
                                type: 'enum:SkillShape[]',
                            },
                        },
                    },
                },
            },
        };
        const enums = {
            SkillShape: {
                name: 'SkillShape',
                comment: 'Skill shape',
                members: [
                    { key: 'Self', value: 'self', comment: '' },
                    { key: 'Arc', value: 'arc', comment: '' },
                ],
            },
        };

        const types = new ConfigTypeGenerator().generate(tables, schemas, enums);

        expect(types.match(/readonly shapes: readonly \$Enums.SkillShape\[\];/gu)).toHaveLength(2);
    });

    it('generates array types for reference fields', () => {
        const tables = [
            {
                tableKey: 'arpg.dungeon.Floor',
                rows: [{ id: 'floor.1', enemyPool: ['enemy.slime'] }],
                schema: {
                    id: 'string',
                    enemyPool: 'ref:arpg.dungeon.Enemy[]',
                },
            },
        ];

        const types = new ConfigTypeGenerator().generate(tables);

        expect(types).toContain('readonly enemyPool: readonly string[];');
    });
});

it('keeps configuration types in stable namespaces when a homonymous table is added', () => {
    const tables = [
        {
            tableKey: 'arpg.gameplay.Rules',
            schema: { id: 'string', difficulty: 'number' },
            rows: [],
        },
        {
            tableKey: 'idle.gameplay.Rules',
            schema: { id: 'string', production: 'number' },
            rows: [],
        },
        { tableKey: 'shared.System', schema: { id: 'string' }, rows: [] },
    ];
    const generator = new ConfigTypeGenerator();
    const generated = generator.generate(tables);
    const [arpg] = tables;
    if (arpg === undefined) {
        throw new Error('Missing ARPG fixture');
    }
    expect(generated).toContain(generator.generate([arpg]).trim());
    expect(generated).toContain(
        'export declare namespace Idle.Gameplay {\n    export interface RulesConfig',
    );
    expect(generated).toContain(
        'export declare namespace Shared {\n    export interface SystemConfig',
    );
    expect(generator.generateTableRegistry(tables)).toContain(
        "readonly 'idle.gameplay.Rules': Config.Idle.Gameplay.RulesConfig",
    );
    expect(generator.generate([...tables].reverse())).toBe(generated);
});
