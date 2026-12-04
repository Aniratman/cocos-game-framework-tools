import type { ConfigEnumValue, ConfigEnums } from '../enums/ConfigEnum.js';

const HEADER = `/**
 * 自动生成文件，请勿手工修改。
 * 来源：configs/tables/<namespace>/schema/<Workbook>.schema.json
 */
`;

export class ConfigEnumGenerator {
    public generate(enums: ConfigEnums): string {
        const parts: string[] = [HEADER];
        for (const definition of Object.values(enums)) {
            if (definition.comment.length > 0) {
                parts.push(`/** ${jsdoc(definition.comment)} */`);
            }
            parts.push(`export const ${definition.name} = {`);
            for (const member of definition.members) {
                if (member.comment.length > 0) {
                    parts.push(`    /** ${jsdoc(member.comment)} */`);
                }
                parts.push(`    ${member.key}: ${renderValue(member.value)},`);
            }
            parts.push('} as const;');
            parts.push(
                `export type ${definition.name} = (typeof ${definition.name})[keyof typeof ${definition.name}];`,
                '',
            );
        }
        return parts.join('\n');
    }
}

function renderValue(value: ConfigEnumValue): string {
    return typeof value === 'number' ? String(value) : quote(value);
}

function quote(value: string): string {
    return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}

function jsdoc(value: string): string {
    return value.replaceAll('*/', '*\\/').replaceAll(/\r?\n/gu, ' ').trim();
}
