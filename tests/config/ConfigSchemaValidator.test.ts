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
                        width: 'int',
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
                        width: 'int',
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

    it('要求每张表都有 Schema，并校验唯一键字段存在', () => {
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

        expect(report.issues.map((issue) => issue.code)).toEqual(
            expect.arrayContaining(['missing-config-schema', 'missing-schema-field']),
        );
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
});
