import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type {
    ConfigEnumDefinition,
    ConfigEnumMember,
    ConfigEnums,
    ConfigEnumValue,
} from '../enums/ConfigEnum';
import type {
    ConfigFieldSchema,
    ConfigSchemas,
    ConfigTableSchema,
} from '../validate/ConfigSchemaValidator';

import { isConfigWorkbookName } from './ConfigDiscovery';

const ENUM_NAME = /^[A-Z][A-Za-z0-9]*$/;
const SCHEMA_SUFFIX = '.schema.json';

export interface ConfigSchemaBundle {
    readonly tables: ConfigSchemas;
    readonly enums: ConfigEnums;
    readonly schemaPathByTable: ReadonlyMap<string, string>;
}

export function workbookSchemaPath(workbookPath: string): string {
    return workbookPath.replace(/\.xlsx$/iu, SCHEMA_SUFFIX);
}

export class ConfigSchemaLoader {
    public async load(root: string): Promise<ConfigSchemaBundle> {
        const files = await findSchemaFiles(root);
        const tables: Record<string, ConfigTableSchema> = {};
        const enums: Record<string, ConfigEnumDefinition> = {};
        const schemaPathByTable = new Map<string, string>();

        for (const path of files) {
            const document = parseDocument(await readFile(path, 'utf8'), path);
            for (const [tableKey, schema] of Object.entries(document.tables)) {
                if (tables[tableKey] !== undefined) {
                    throw new Error(`Duplicate config schema table: ${tableKey}`);
                }
                tables[tableKey] = schema;
                schemaPathByTable.set(tableKey, path);
            }
            for (const [enumName, definition] of Object.entries(document.enums)) {
                if (enums[enumName] !== undefined) {
                    throw new Error(`Duplicate config enum: ${enumName}`);
                }
                enums[enumName] = definition;
            }
        }

        return { tables, enums, schemaPathByTable };
    }
}

async function findSchemaFiles(root: string): Promise<string[]> {
    const results: string[] = [];
    const visit = async (directory: string): Promise<void> => {
        const entries = await readdir(directory, { withFileTypes: true });
        entries.sort((left, right) => left.name.localeCompare(right.name));
        const sidecars = new Set(
            entries
                .filter((entry) => entry.isFile() && isConfigWorkbookName(entry.name))
                .map((entry) => workbookSchemaPath(entry.name)),
        );

        for (const entry of entries) {
            const path = join(directory, entry.name);
            if (entry.isDirectory()) {
                await visit(path);
            } else if (entry.isFile() && entry.name.endsWith(SCHEMA_SUFFIX)) {
                if (!sidecars.has(entry.name)) {
                    throw new Error(
                        `Place the schema next to its matching Excel workbook: ${path}`,
                    );
                }
                results.push(path);
            }
        }
    };

    await visit(root);
    return results;
}

function parseDocument(
    content: string,
    path: string,
): Pick<ConfigSchemaBundle, 'tables' | 'enums'> {
    let parsed: unknown;
    try {
        parsed = JSON.parse(content);
    } catch (error: unknown) {
        throw new Error(
            `Invalid config schema JSON ${path}: ${error instanceof Error ? error.message : String(error)}`,
        );
    }

    const document = requireRecord(parsed, `Config schema root must be an object: ${path}`);
    return {
        tables: parseTables(document.tables, path),
        enums: parseEnums(document.enums, path),
    };
}

function parseEnums(value: unknown, path: string): Readonly<Record<string, ConfigEnumDefinition>> {
    if (value === undefined) {
        return {};
    }

    const definitions = requireRecord(value, `Config schema enums must be an object: ${path}`);
    const parsed: Record<string, ConfigEnumDefinition> = {};
    for (const [name, definition] of Object.entries(definitions)) {
        if (!ENUM_NAME.test(name)) {
            throw new Error(`Invalid config enum name: ${name}`);
        }
        const fields = requireRecord(
            definition,
            `Config enum definition must be an object: ${name}`,
        );
        const members = parseEnumMembers(fields.members, name);
        parsed[name] = {
            name,
            comment: optionalString(fields.comment, `${name}.comment`),
            members,
        };
    }
    return parsed;
}

function parseEnumMembers(value: unknown, enumName: string): readonly ConfigEnumMember[] {
    if (!Array.isArray(value)) {
        throw new Error(`Config enum members must be an array: ${enumName}`);
    }

    const keys = new Set<string>();
    const values = new Set<string>();
    return value.map((rawMember, index) => {
        const member = requireRecord(
            rawMember,
            `Config enum member must be an object: ${enumName}[${index}]`,
        );
        const key = requireString(member.key, `${enumName}[${index}].key`);
        if (!ENUM_NAME.test(key)) {
            throw new Error(`Invalid config enum member key: ${enumName}.${key}`);
        }
        const memberValue = enumValue(member.value, `${enumName}.${key}.value`);
        const valueKey = `${typeof memberValue}:${String(memberValue)}`;
        if (keys.has(key)) {
            throw new Error(`Duplicate config enum member key: ${enumName}.${key}`);
        }
        if (values.has(valueKey)) {
            throw new Error(`Duplicate config enum value: ${enumName}=${String(memberValue)}`);
        }
        keys.add(key);
        values.add(valueKey);
        return {
            key,
            value: memberValue,
            comment: optionalString(member.comment, `${enumName}.${key}.comment`),
        };
    });
}

function parseTables(value: unknown, path: string): Readonly<Record<string, ConfigTableSchema>> {
    const tables = requireRecord(value, `Config schema tables must be an object: ${path}`);
    const parsed: Record<string, ConfigTableSchema> = {};

    for (const [tableKey, value] of Object.entries(tables)) {
        const table = requireRecord(value, `Config schema table must be an object: ${tableKey}`);
        const fields = parseFields(table.fields, tableKey);
        parsed[tableKey] = {
            ...fields,
            ...parseConstants(table.constants, tableKey, fields.fields),
            ...parseUnique(table.unique, tableKey),
        };
    }
    return parsed;
}

function parseConstants(
    value: unknown,
    tableKey: string,
    fields: ConfigTableSchema['fields'],
): Pick<ConfigTableSchema, 'constants'> {
    if (value === undefined) {
        return {};
    }
    const path = `${tableKey}.constants`;
    const definition = requireRecord(value, `Config schema ${path} must be an object`);
    const typeField = requireString(definition.typeField, `${path}.typeField`);
    const valueField = requireString(definition.valueField, `${path}.valueField`);
    const metadata =
        definition.metadata === undefined
            ? []
            : requireStringArray(definition.metadata, `${path}.metadata`);
    const columns = ['id', typeField, valueField, ...metadata];
    if (new Set(columns).size !== columns.length) {
        throw new Error(`Config schema ${path} columns must be distinct`);
    }
    const optionsField = fields?.[valueField]?.inField;
    return {
        constants: {
            typeField,
            valueField,
            metadata,
            ...(optionsField === undefined ? {} : { optionsField }),
        },
    };
}

function parseFields(value: unknown, tableKey: string): Pick<ConfigTableSchema, 'fields'> {
    if (value === undefined) {
        return {};
    }

    const fields = requireRecord(value, `Config schema fields must be an object: ${tableKey}`);
    const parsed: Record<string, ConfigFieldSchema> = {};
    for (const [field, value] of Object.entries(fields)) {
        const definition = requireRecord(
            value,
            `Config schema field must be an object: ${tableKey}.${field}`,
        );
        parsed[field] = parseFieldDefinition(definition, `${tableKey}.${field}`);
    }
    return { fields: parsed };
}

function parseFieldDefinition(
    definition: Readonly<Record<string, unknown>>,
    fieldPath: string,
): ConfigFieldSchema {
    const integer = definition.integer;
    if (integer !== undefined && typeof integer !== 'boolean') {
        throw new Error(`Config schema ${fieldPath}.integer must be a boolean`);
    }
    return {
        ...(integer === undefined ? {} : { integer }),
        ...(definition.type === undefined
            ? {}
            : { type: requireString(definition.type, `${fieldPath}.type`) }),
        ...(definition.enum === undefined
            ? {}
            : { enum: requireStringArray(definition.enum, `${fieldPath}.enum`) }),
        ...(definition.ref === undefined
            ? {}
            : { ref: requireString(definition.ref, `${fieldPath}.ref`) }),
        ...(definition.min === undefined
            ? {}
            : { min: requireNumber(definition.min, `${fieldPath}.min`) }),
        ...(definition.max === undefined
            ? {}
            : { max: requireNumber(definition.max, `${fieldPath}.max`) }),
        ...(definition.minField === undefined
            ? {}
            : { minField: requireString(definition.minField, `${fieldPath}.minField`) }),
        ...(definition.maxField === undefined
            ? {}
            : { maxField: requireString(definition.maxField, `${fieldPath}.maxField`) }),
        ...(definition.inField === undefined
            ? {}
            : { inField: requireString(definition.inField, `${fieldPath}.inField`) }),
        ...(definition.required === undefined
            ? {}
            : {
                  required: requireStringArray(definition.required, `${fieldPath}.required`),
              }),
        ...(definition.properties === undefined
            ? {}
            : {
                  properties: parseProperties(definition.properties, `${fieldPath}.properties`),
              }),
    };
}

function parseProperties(
    value: unknown,
    fieldPath: string,
): Readonly<Record<string, ConfigFieldSchema>> {
    const properties = requireRecord(
        value,
        `Config schema properties must be an object: ${fieldPath}`,
    );
    const parsed: Record<string, ConfigFieldSchema> = {};
    for (const [property, definition] of Object.entries(properties)) {
        parsed[property] = parseFieldDefinition(
            requireRecord(
                definition,
                `Config schema property must be an object: ${fieldPath}.${property}`,
            ),
            `${fieldPath}.${property}`,
        );
    }
    return parsed;
}

function parseUnique(value: unknown, tableKey: string): Pick<ConfigTableSchema, 'unique'> {
    if (value === undefined) {
        return {};
    }
    if (!Array.isArray(value)) {
        throw new Error(`Config schema unique must be an array: ${tableKey}`);
    }

    return {
        unique: value.map((fields, index) =>
            requireStringArray(fields, `${tableKey}.unique[${index}]`),
        ),
    };
}

function requireRecord(value: unknown, message: string): Readonly<Record<string, unknown>> {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(message);
    }
    return value as Readonly<Record<string, unknown>>;
}

function requireString(value: unknown, field: string): string {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new Error(`Config schema ${field} must be a non-empty string`);
    }
    return value;
}

function optionalString(value: unknown, field: string): string {
    if (value === undefined) {
        return '';
    }
    if (typeof value !== 'string') {
        throw new Error(`Config schema ${field} must be a string`);
    }
    return value;
}

function enumValue(value: unknown, field: string): ConfigEnumValue {
    if (typeof value === 'string') {
        return value;
    }
    if (typeof value === 'number' && Number.isInteger(value)) {
        return value;
    }
    throw new Error(`Config schema ${field} must be a string or integer`);
}

function requireStringArray(value: unknown, field: string): readonly string[] {
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
        throw new Error(`Config schema ${field} must be a string array`);
    }
    return value;
}

function requireNumber(value: unknown, field: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`Config schema ${field} must be a finite number`);
    }
    return value;
}
