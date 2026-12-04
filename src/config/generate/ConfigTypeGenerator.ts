import { parseConfigEnumType } from '../enums/ConfigEnum.js';
import type { ConfigEnums } from '../enums/ConfigEnum.js';
import type {
    ConfigFieldSchema,
    ConfigSchemas,
    ConfigTableSchema,
} from '../validate/ConfigSchemaValidator.js';

export interface ConfigTableData {
    readonly tableKey: string;
    readonly rows: readonly Readonly<Record<string, unknown>>[];
    readonly schema: Readonly<Record<string, string>>;
    readonly descriptions?: Readonly<Record<string, string>>;
}

export class ConfigTypeGenerator {
    public generate(
        tables: readonly ConfigTableData[],
        schemas: ConfigSchemas = {},
        enums: ConfigEnums = {},
    ): string {
        const sorted = this.sorted(tables);
        const usedEnums = collectEnumRefs(sorted, schemas);
        for (const enumName of usedEnums) {
            if (enums[enumName] === undefined) {
                throw new Error(`Config type references unknown enum: ${enumName}`);
            }
        }
        const importLine =
            usedEnums.length === 0
                ? ''
                : `import type { ${usedEnums.join(', ')} } from './ConfigEnums';\n\n`;
        return `${importLine}${sorted
            .map((table) => this.generateTable(table, schemas[table.tableKey]))
            .join('\n\n')}`;
    }

    public generateTableKeys(tables: readonly ConfigTableData[]): string {
        const keys = this.sorted(tables).map((table) => quote(table.tableKey));
        return `export const TABLE_KEYS = [\n${keys
            .map((key) => `    ${key},`)
            .join('\n')}\n] as const;\n\nexport type TableKey = (typeof TABLE_KEYS)[number];\n`;
    }

    public generateIdTypes(tables: readonly ConfigTableData[]): string {
        return `${this.sorted(tables)
            .map((table) => {
                const name = this.tableName(table);
                return `export type ${name}Id = string & { readonly __tableId: ${quote(table.tableKey)} };`;
            })
            .join('\n')}\n`;
    }

    public generateTableRegistry(tables: readonly ConfigTableData[]): string {
        const sorted = this.sorted(tables);
        const typeImports = sorted.map((table) => this.tableInterfaceName(table)).join(', ');
        const entries = sorted
            .map(
                (table) =>
                    `    readonly ${quote(table.tableKey)}: ${this.tableInterfaceName(table)};`,
            )
            .join('\n');
        return `import type { ${typeImports} } from './ConfigTypes';\n\nexport interface ConfigTableRegistry {\n${entries}\n}\n\nexport type ConfigTableKey = keyof ConfigTableRegistry;\n`;
    }

    private generateTable(table: ConfigTableData, schema: ConfigTableSchema | undefined): string {
        const tableName = this.tableInterfaceName(table);
        const fields = Object.entries(table.schema)
            .map(([field, type]) => {
                const description = table.descriptions?.[field]?.trim();
                const comment =
                    description === undefined || description.length === 0
                        ? ''
                        : `    /** ${jsdoc(description)} */\n`;
                return `${comment}    readonly ${field}: ${this.fieldType(
                    type,
                    schema?.fields?.[field],
                    table,
                    field,
                )};`;
            })
            .join('\n');
        return `export interface ${tableName} {\n${fields}\n}`;
    }

    private fieldType(
        rawType: string,
        schema: ConfigFieldSchema | undefined,
        table: ConfigTableData,
        field: string,
    ): string {
        const enumType = parseConfigEnumType(rawType);
        if (enumType !== undefined) {
            return enumType.isArray ? `readonly ${enumType.name}[]` : enumType.name;
        }

        if (schema?.properties !== undefined) {
            const objectType = this.objectType(schema);
            return rawType.endsWith('[]') || schema.type?.endsWith('[]') === true
                ? `readonly ${objectType}[]`
                : objectType;
        }

        if (schema?.enum !== undefined) {
            const values = schema.enum.map((value) => quote(value)).join(' | ');
            if (rawType.endsWith('[]')) {
                return `readonly (${values})[]`;
            }
            return this.hasEmptyValue(table, field) ? `${values} | ''` : values;
        }

        return mapType(schema?.type ?? rawType);
    }

    private objectType(schema: ConfigFieldSchema): string {
        const properties = Object.entries(schema.properties ?? {});
        if (properties.length === 0) {
            return 'Readonly<Record<string, unknown>>';
        }
        const fields = properties
            .map(([name, property]) => `readonly ${name}: ${this.nestedType(property)};`)
            .join(' ');
        return `Readonly<{ ${fields} }>`;
    }

    private nestedType(schema: ConfigFieldSchema): string {
        const enumType = schema.type === undefined ? undefined : parseConfigEnumType(schema.type);
        if (enumType !== undefined) {
            return enumType.isArray ? `readonly ${enumType.name}[]` : enumType.name;
        }
        if (schema.properties !== undefined) {
            const objectType = this.objectType(schema);
            return schema.type?.endsWith('[]') === true ? `readonly ${objectType}[]` : objectType;
        }
        if (schema.enum !== undefined) {
            const values = schema.enum.map((value) => quote(value)).join(' | ');
            return schema.type?.endsWith('[]') === true ? `readonly (${values})[]` : values;
        }
        return mapType(schema.type ?? 'string');
    }

    private hasEmptyValue(table: ConfigTableData, field: string): boolean {
        return table.rows.some((row) => row[field] === '' || row[field] === null);
    }

    private sorted(tables: readonly ConfigTableData[]): ConfigTableData[] {
        return [...tables].sort((left, right) => left.tableKey.localeCompare(right.tableKey));
    }

    private tableName(table: ConfigTableData): string {
        return table.tableKey.split('.').at(-1) ?? 'Unknown';
    }

    private tableInterfaceName(table: ConfigTableData): string {
        return `${this.tableName(table)}Config`;
    }
}

function collectEnumRefs(
    tables: readonly ConfigTableData[],
    schemas: ConfigSchemas,
): readonly string[] {
    const result = new Set<string>();
    const collectType = (type: string | undefined): void => {
        if (type === undefined) {
            return;
        }
        const enumType = parseConfigEnumType(type);
        if (enumType !== undefined) {
            result.add(enumType.name);
        }
    };
    const collectField = (field: ConfigFieldSchema | undefined): void => {
        if (field === undefined) {
            return;
        }
        collectType(field.type);
        for (const child of Object.values(field.properties ?? {})) {
            collectField(child);
        }
    };
    for (const table of tables) {
        for (const type of Object.values(table.schema)) {
            collectType(type);
        }
        for (const field of Object.values(schemas[table.tableKey]?.fields ?? {})) {
            collectField(field);
        }
    }
    return Array.from(result).sort((left, right) => left.localeCompare(right));
}

function quote(value: string): string {
    return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}

function jsdoc(value: string): string {
    return value.replaceAll('*/', '*\\/').replaceAll(/\r?\n/gu, ' ').trim();
}

function mapType(type: string): string {
    if (type.startsWith('ref:') || type.startsWith('asset:')) {
        return type.endsWith('[]') ? 'readonly string[]' : 'string';
    }
    if (type === 'object') {
        return 'Readonly<Record<string, unknown>>';
    }
    if (type === 'object[]') {
        return 'readonly Readonly<Record<string, unknown>>[]';
    }
    if (type === 'number') {
        return 'number';
    }
    if (type === 'bool') {
        return 'boolean';
    }
    if (type === 'number[]') {
        return 'readonly number[]';
    }
    if (type === 'bool[]') {
        return 'readonly boolean[]';
    }
    if (type === 'string[]') {
        return 'readonly string[]';
    }
    return 'string';
}
