import { describe, expect, it } from 'vitest';

import { ConfigEnumGenerator } from '../../src/config/generate/ConfigEnumGenerator';

describe('Config enums', () => {
    it('generates runtime enums from schema configuration', () => {
        const output = new ConfigEnumGenerator().generate({
            SkillShape: {
                name: 'SkillShape',
                comment: 'Skill hit shape',
                members: [
                    { key: 'Self', value: 'self', comment: 'Self' },
                    { key: 'Arc', value: 'arc', comment: 'Arc' },
                ],
            },
            SettingType: {
                name: 'SettingType',
                comment: 'Setting value type',
                members: [
                    { key: 'Number', value: 'number', comment: 'Number' },
                    { key: 'Bool', value: 'bool', comment: 'Boolean' },
                ],
            },
        });

        expect(output).toContain('export const SkillShape');
        expect(output).toContain("Self: 'self'");
        expect(output).toContain('export type SkillShape');
        expect(output).toContain('export const SettingType');
    });
});
