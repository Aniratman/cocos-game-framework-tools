import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import type {
    ConfigFieldSchema,
    ConfigSchemas,
    ConfigTableSchema,
} from '../validate/ConfigSchemaValidator';

export class ConfigSchemaLoader {
    public async load(root: string): Promise<ConfigSchemas> {
        const files = await findSchemaFiles(root);
        const schemas: Record<string, ConfigTableSchema> = {};

        for (const path of files) {
            const document = parseDocument(await readFile(path, 'utf8'), path);
            for (const [tableKey, schema] of Object.entries(document)) {
                if (schemas[tableKey] !== undefined) {
                    throw new Error(`Duplicate config schema table: ${tableKey}`);
                }
                schemas[tableKey] = schema;
            }
        }

        return schemas;
    }
}

async function findSchemaFiles(root: string): Promise<string[]> {
    const results: string[] = [];
    const visit = async (directory: string): Promise<void> => {
        const entries = await readdir(directory, { withFileTypes: true });
        entries.sort((left, right) => left.name.localeCompare(right.name));

        for (const entry of entries) {
            const path = join(directory, entry.name);
            if (entry.isDirectory()) {
                await visit(path);
            } else if (
                entry.isFile() &&
                basename(directory) === 'schema' &&
                entry.name.endsWith('.schema.json')
            ) {
                results.push(path);
            }
        }
    };

    await visit(root);
    return results;
}

function parseDocument(content: string, path: string): Readonly<Record<string, ConfigTableSchema>> {
    let parsed: unknown;
    try {
        parsed = JSON.parse(content);
    } catch (error: unknown) {
        throw new Error(
            `Invalid config schema JSON ${path}: ${error instanceof Error ? error.message : String(error)}`,
        );
    }

    const document = requireRecord(parsed, `Config schema root must be an object: ${path}`);
    return parseTables(document.tables, path);
}

function parseTables(value: unknown, path: string): Readonly<Record<string, ConfigTableSchema>> {
    const tables = requireRecord(value, `Config schema tables must be an object: ${path}`);
    const parsed: Record<string, ConfigTableSchema> = {};

    for (const [tableKey, value] of Object.entries(tables)) {
        const table = requireRecord(value, `Config schema table must be an object: ${tableKey}`);
        parsed[tableKey] = {
            ...parseFields(table.fields, tableKey),
            ...parseUnique(table.unique, tableKey),
        };
    }
    return parsed;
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
        parsed[field] = {
            ...(definition.enum === undefined
                ? {}
                : { enum: requireStringArray(definition.enum, `${tableKey}.${field}.enum`) }),
            ...(definition.ref === undefined
                ? {}
                : { ref: requireString(definition.ref, `${tableKey}.${field}.ref`) }),
            ...(definition.min === undefined
                ? {}
                : { min: requireNumber(definition.min, `${tableKey}.${field}.min`) }),
            ...(definition.max === undefined
                ? {}
                : { max: requireNumber(definition.max, `${tableKey}.${field}.max`) }),
            ...(definition.minField === undefined
                ? {}
                : {
                      minField: requireString(definition.minField, `${tableKey}.${field}.minField`),
                  }),
            ...(definition.maxField === undefined
                ? {}
                : {
                      maxField: requireString(definition.maxField, `${tableKey}.${field}.maxField`),
                  }),
            ...(definition.inField === undefined
                ? {}
                : {
                      inField: requireString(definition.inField, `${tableKey}.${field}.inField`),
                  }),
        };
    }
    return { fields: parsed };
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
