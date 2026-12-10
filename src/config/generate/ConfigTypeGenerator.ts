import { constantColumnType, constantRows, constantValueType } from '../ConstantTable';
import type { ConstantTableSchema } from '../ConstantTable';
import { parseConfigEnumType } from '../enums/ConfigEnum';
import type { ConfigEnums } from '../enums/ConfigEnum';
import type {
    ConfigFieldSchema,
    ConfigSchemas,
    ConfigTableSchema,
} from '../validate/ConfigSchemaValidator';

export interface ConfigTableData {
    readonly tableKey: string;
    readonly rows: readonly Readonly<Record<string, unknown>>[];
    readonly schema: Readonly<Record<string, string>>;
    readonly descriptions?: Readonly<Record<string, string>>;
    readonly constants?: ConstantTableSchema;
}

export class ConfigTypeGenerator {
    public generate(
        tables: readonly ConfigTableData[],
        schemas: ConfigSchemas = {},
        enums: ConfigEnums = {},
    ): string {
        const usedEnums = collectEnumRefs(tables, schemas);
        for (const enumName of usedEnums) {
            if (enums[enumName] === undefined) {
                throw new Error(`Config type references unknown enum: ${enumName}`);
            }
        }
        const importLine =
            usedEnums.length === 0 ? '' : "import type * as $Enums from './ConfigEnums';\n\n";
        return importLine + this.generateNamespaces(tables, schemas);
    }

    public generateTableRegistry(tables: readonly ConfigTableData[]): string {
        const entries = this.sorted(tables)
            .map(({ tableKey }) => {
                const { namespace, sheet } = describeTable(tableKey);
                const qualified = namespace === '' ? sheet : namespace + '.' + sheet;
                return `    readonly ${quote(tableKey)}: Config.${qualified}Config;`;
            })
            .join('\n');
        const imports =
            tables.length === 0 ? '' : "import type * as Config from './ConfigTypes';\n\n";
        return `${imports}export interface ConfigTableRegistry {\n${entries}\n}\n\nexport type ConfigTableKey = keyof ConfigTableRegistry;\n`;
    }

    private generateTable(
        table: ConfigTableData,
        tableName: string,
        schema: ConfigTableSchema | undefined,
    ): string {
        if (table.constants !== undefined) {
            return this.generateConstants(table, tableName, table.constants, schema);
        }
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

    private generateConstants(
        table: ConfigTableData,
        tableName: string,
        constants: ConstantTableSchema,
        schema: ConfigTableSchema | undefined,
    ): string {
        const columns = [constants.valueField, ...constants.metadata];
        const fields = constantRows(table.rows).map((row) => {
            const valueType = constantValueType(row[constants.typeField]);
            const description = typeof row.description === 'string' ? row.description.trim() : '';
            const comment = description === '' ? '' : `    /** ${jsdoc(description)} */\n`;
            const key = JSON.stringify(row.id);
            if (constants.metadata.length === 0) {
                return `${comment}    readonly ${key}: ${mapType(valueType)};`;
            }
            const properties = columns.map((field) => {
                const declared = table.schema[field] ?? 'string';
                const type = constantColumnType(constants, valueType, field, declared);
                const fieldSchema =
                    field === constants.valueField || field === constants.optionsField
                        ? undefined
                        : schema?.fields?.[field];
                return `readonly ${JSON.stringify(field)}: ${this.fieldType(type, fieldSchema, table, field)};`;
            });
            return `${comment}    readonly ${key}: { ${properties.join(' ')} };`;
        });
        return `export interface ${tableName} {\n${fields.join('\n')}\n}`;
    }

    private fieldType(
        rawType: string,
        schema: ConfigFieldSchema | undefined,
        table: ConfigTableData,
        field: string,
    ): string {
        const enumType = parseConfigEnumType(rawType);
        if (enumType !== undefined) {
            const reference = '$Enums.' + enumType.name;
            return enumType.isArray ? `readonly ${reference}[]` : reference;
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
            const reference = '$Enums.' + enumType.name;
            return enumType.isArray ? `readonly ${reference}[]` : reference;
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

    private generateNamespaces(tables: readonly ConfigTableData[], schemas: ConfigSchemas): string {
        const groups = new Map<string, string[]>();
        for (const table of this.sorted(tables)) {
            const { namespace, sheet } = describeTable(table.tableKey);
            const declarations = groups.get(namespace) ?? [];
            declarations.push(this.generateTable(table, sheet + 'Config', schemas[table.tableKey]));
            groups.set(namespace, declarations);
        }
        return [...groups]
            .map(([namespace, declarations]) => {
                const body = declarations.join('\n\n');
                if (namespace === '') {
                    return body;
                }
                const indented = body
                    .split('\n')
                    .map((line) => (line === '' ? '' : '    ' + line))
                    .join('\n');
                return `export declare namespace ${namespace} {\n${indented}\n}`;
            })
            .join('\n\n');
    }
}

function describeTable(tableKey: string): { readonly namespace: string; readonly sheet: string } {
    const parts = tableKey.split('.');
    const sheet = parts.pop() ?? tableKey;
    const namespace = parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('.');
    return { namespace, sheet };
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
