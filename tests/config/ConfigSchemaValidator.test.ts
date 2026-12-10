import { describe, expect, it } from 'vitest';

import { ConfigSchemaValidator } from '../../src/config/validate/ConfigSchemaValidator';

describe('配置 Schema 校验器', () => {
    it('接受枚举、外键与复合唯一键', () => {
        const report = new ConfigSchemaValidator().validate(
            [
                {
                    tableKey: 'arpg.combat.Weapon',
                    rows: [{ id: 'weapon.sword' }],
                    schema: { id: 'string' },
                },
                {
                    tableKey: 'arpg.combat.Skill',
                    rows: [{ id: 'skill.slash', shape: 'arc', weaponId: 'weapon.sword' }],
                    schema: {
                        id: 'string',
                        shape: 'string',
                        weaponId: 'string',
                        width: 'number',
                    },
                },
            ],
            {
                'arpg.combat.Weapon': {},
                'arpg.combat.Skill': {
                    fields: {
                        shape: { enum: ['self', 'arc', 'line', 'circle'] },
                        weaponId: { ref: 'arpg.combat.Weapon' },
                    },
                    unique: [['shape', 'weaponId']],
                },
            },
        );

        expect(report.ok).toBe(true);
        expect(report.issues).toEqual([]);
    });

    it('拒绝未知表字段、非法枚举、缺失引用与重复唯一键', () => {
        const report = new ConfigSchemaValidator().validate(
            [
                {
                    tableKey: 'arpg.combat.Weapon',
                    rows: [{ id: 'weapon.sword' }],
                    schema: { id: 'string' },
                },
                {
                    tableKey: 'arpg.combat.Skill',
                    rows: [
                        {
                            id: 'skill.a',
                            shape: 'invalid',
                            weaponId: 'weapon.missing',
                            width: -1,
                        },
                        {
                            id: 'skill.b',
                            shape: 'invalid',
                            weaponId: 'weapon.missing',
                            width: 1,
                        },
                    ],
                    schema: {
                        id: 'string',
                        shape: 'string',
                        weaponId: 'string',
                        width: 'number',
                    },
                },
            ],
            {
                'arpg.combat.Weapon': {},
                'arpg.combat.Skill': {
                    fields: {
                        shape: { enum: ['self', 'arc', 'line', 'circle'] },
                        weaponId: { ref: 'arpg.combat.Weapon' },
                        missing: { enum: ['unused'] },
                        width: { min: 1 },
                    },
                    unique: [['shape', 'weaponId']],
                },
                'arpg.combat.Unknown': {
                    fields: {},
                },
            },
        );

        expect(report.ok).toBe(false);
        expect(report.issues.map((issue) => issue.code)).toEqual(
            expect.arrayContaining([
                'missing-schema-table',
                'missing-schema-field',
                'invalid-enum-value',
                'missing-reference',
                'duplicate-unique-key',
                'below-minimum',
            ]),
        );
    });

    it('校验已声明 Schema 的唯一键字段存在', () => {
        const report = new ConfigSchemaValidator().validate(
            [
                {
                    tableKey: 'shared.config.System',
                    rows: [{ id: 'system.a' }],
                    schema: { id: 'string' },
                },
                {
                    tableKey: 'shared.settings.SettingDefinition',
                    rows: [{ id: 'setting.volume' }],
                    schema: { id: 'string' },
                },
            ],
            {
                'shared.config.System': {
                    unique: [['missing']],
                },
            },
        );

        expect(report.issues.map((issue) => issue.code)).toContain('missing-schema-field');
        expect(report.issues.map((issue) => issue.code)).not.toContain('missing-config-schema');
    });

    it('按同一行的范围字段和选项字段校验值', () => {
        const report = new ConfigSchemaValidator().validate(
            [
                {
                    tableKey: 'shared.settings.SettingDefinition',
                    rows: [
                        {
                            id: 'setting.volume',
                            defaultValue: 2,
                            minValue: 0,
                            maxValue: 1,
                            options: [],
                        },
                    ],
                    schema: {
                        id: 'string',
                        defaultValue: 'number',
                        minValue: 'number',
                        maxValue: 'number',
                        options: 'string[]',
                    },
                },
            ],
            {
                'shared.settings.SettingDefinition': {
                    fields: {
                        defaultValue: {
                            minField: 'minValue',
                            maxField: 'maxValue',
                            inField: 'options',
                        },
                    },
                },
            },
        );

        expect(report.issues.map((issue) => issue.code)).toContain('above-maximum');
    });

    it('校验集中枚举引用和嵌套对象字段', () => {
        const report = new ConfigSchemaValidator().validate(
            [
                {
                    tableKey: 'arpg.example.Config',
                    rows: [
                        {
                            id: 'config.a',
                            payload: {
                                quality: 'invalid',
                                stats: {
                                    attack: -1,
                                },
                            },
                        },
                    ],
                    schema: {
                        id: 'string',
                        payload: 'object',
                    },
                },
            ],
            {
                'arpg.example.Config': {
                    fields: {
                        payload: {
                            required: ['quality', 'enabled'],
                            properties: {
                                quality: {
                                    type: 'enum:Quality',
                                },
                                enabled: {
                                    enum: ['true', 'false'],
                                },
                                stats: {
                                    required: ['attack'],
                                    properties: {
                                        attack: {
                                            min: 0,
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
            },
            {
                Quality: {
                    name: 'Quality',
                    comment: '',
                    members: [
                        { key: 'Common', value: 'common', comment: '' },
                        { key: 'Rare', value: 'rare', comment: '' },
                    ],
                },
            },
        );

        expect(report.issues.map((issue) => issue.code)).toEqual(
            expect.arrayContaining(['invalid-enum-value', 'missing-object-field', 'below-minimum']),
        );
    });

    it('validates every object in an object array against nested properties', () => {
        const report = new ConfigSchemaValidator().validate(
            [
                {
                    tableKey: 'arpg.example.Config',
                    rows: [
                        {
                            id: 'config.a',
                            payloads: [
                                { mode: 'self', count: 1 },
                                { mode: 'invalid', count: -1 },
                            ],
                        },
                    ],
                    schema: {
                        id: 'string',
                        payloads: 'object[]',
                    },
                },
            ],
            {
                'arpg.example.Config': {
                    fields: {
                        payloads: {
                            type: 'object[]',
                            required: ['mode', 'count'],
                            properties: {
                                mode: {
                                    type: 'enum:SkillShape',
                                },
                                count: {
                                    type: 'number',
                                    min: 0,
                                },
                            },
                        },
                    },
                },
            },
            {
                SkillShape: {
                    name: 'SkillShape',
                    comment: '',
                    members: [
                        { key: 'Self', value: 'self', comment: '' },
                        { key: 'Arc', value: 'arc', comment: '' },
                    ],
                },
            },
        );

        expect(report.issues.map((issue) => issue.code)).toEqual(
            expect.arrayContaining(['invalid-enum-value', 'below-minimum']),
        );
    });

    it('rejects nested values that do not match their declared type', () => {
        const report = new ConfigSchemaValidator().validate(
            [
                {
                    tableKey: 'arpg.example.Config',
                    rows: [
                        {
                            id: 'config.a',
                            payload: {
                                enabled: 'true',
                                count: '1.5',
                                tags: 'fire',
                            },
                        },
                    ],
                    schema: {
                        id: 'string',
                        payload: 'object',
                    },
                },
            ],
            {
                'arpg.example.Config': {
                    fields: {
                        payload: {
                            type: 'object',
                            required: ['enabled', 'count', 'tags'],
                            properties: {
                                enabled: {
                                    type: 'bool',
                                },
                                count: {
                                    type: 'number',
                                },
                                tags: {
                                    type: 'string[]',
                                },
                            },
                        },
                    },
                },
            },
        );

        expect(report.issues.map((issue) => issue.code)).toEqual(
            expect.arrayContaining(['invalid-nested-type']),
        );
    });

    it('reports enum references missing from the central registry without data rows', () => {
        const report = new ConfigSchemaValidator().validate(
            [
                {
                    tableKey: 'arpg.example.Config',
                    rows: [{ id: 'config.a', shape: '' }],
                    schema: {
                        id: 'string',
                        shape: 'enum:MissingEnum',
                    },
                },
            ],
            {
                'arpg.example.Config': {
                    fields: {
                        shape: {
                            type: 'string',
                        },
                    },
                },
            },
            {},
        );

        expect(report.issues.map((issue) => issue.code)).toContain('missing-enum');
    });
});
