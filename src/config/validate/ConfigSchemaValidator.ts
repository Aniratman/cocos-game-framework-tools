import type { TableValidationInput, ValidationIssue, ValidationReport } from './ReferenceValidator';

export interface ConfigFieldSchema {
    readonly enum?: readonly string[];
    readonly ref?: string;
    readonly min?: number;
    readonly max?: number;
    readonly minField?: string;
    readonly maxField?: string;
    readonly inField?: string;
}

export interface ConfigTableSchema {
    readonly fields?: Readonly<Record<string, ConfigFieldSchema>>;
    readonly unique?: readonly (readonly string[])[];
}

export type ConfigSchemas = Readonly<Record<string, ConfigTableSchema>>;

export class ConfigSchemaValidator {
    public validate(
        tables: readonly TableValidationInput[],
        schemas: ConfigSchemas,
    ): ValidationReport {
        const tablesByKey = new Map(tables.map((table) => [table.tableKey, table] as const));
        const tableIds = new Map(
            tables.map((table) => [
                table.tableKey,
                new Set(
                    table.rows.flatMap((row) =>
                        typeof row.id === 'string' && row.id.length > 0 ? [row.id] : [],
                    ),
                ),
            ]),
        );
        const issues: ValidationIssue[] = [];

        for (const table of tables) {
            if (schemas[table.tableKey] === undefined) {
                issues.push({
                    code: 'missing-config-schema',
                    message: `Table does not have a config schema: ${table.tableKey}`,
                    tableKey: table.tableKey,
                    rowNumber: 0,
                    field: '',
                });
            }
        }

        for (const [tableKey, schema] of Object.entries(schemas)) {
            const table = tablesByKey.get(tableKey);
            if (table === undefined) {
                issues.push({
                    code: 'missing-schema-table',
                    message: `Schema table does not exist: ${tableKey}`,
                    tableKey,
                    rowNumber: 0,
                    field: '',
                });
                continue;
            }

            for (const [field, fieldSchema] of Object.entries(schema.fields ?? {})) {
                if (!(field in table.schema)) {
                    issues.push({
                        code: 'missing-schema-field',
                        message: `Schema field does not exist: ${tableKey}.${field}`,
                        tableKey,
                        rowNumber: 0,
                        field,
                    });
                    continue;
                }

                this.validateField(table, field, fieldSchema, tableIds, issues);
            }

            for (const unique of schema.unique ?? []) {
                const missing = unique.filter((field) => !(field in table.schema));
                for (const field of missing) {
                    issues.push({
                        code: 'missing-schema-field',
                        message: `Unique field does not exist: ${tableKey}.${field}`,
                        tableKey,
                        rowNumber: 0,
                        field,
                    });
                }
                if (missing.length === 0) {
                    this.validateUnique(table, unique, issues);
                }
            }
        }

        return {
            ok: issues.length === 0,
            issues,
        };
    }

    private validateField(
        table: TableValidationInput,
        field: string,
        schema: ConfigFieldSchema,
        tableIds: ReadonlyMap<string, ReadonlySet<string>>,
        issues: ValidationIssue[],
    ): void {
        for (let index = 0; index < table.rows.length; index += 1) {
            const row = table.rows[index];
            if (row === undefined) {
                continue;
            }

            for (const value of valuesOf(row[field])) {
                if (value === '') {
                    continue;
                }

                if (schema.enum !== undefined && !schema.enum.includes(value)) {
                    issues.push({
                        code: 'invalid-enum-value',
                        message: `Invalid enum value: ${table.tableKey}.${field}=${value}`,
                        tableKey: table.tableKey,
                        rowNumber: index + 4,
                        field,
                    });
                }

                if (schema.ref !== undefined && !tableIds.get(schema.ref)?.has(value)) {
                    issues.push({
                        code: 'missing-reference',
                        message: `Missing reference: ${schema.ref}.${value}`,
                        tableKey: table.tableKey,
                        rowNumber: index + 4,
                        field,
                    });
                }

                const numeric = Number(value);
                const minimum = schema.min ?? numericField(row, schema.minField);
                const maximum = schema.max ?? numericField(row, schema.maxField);
                if (minimum !== undefined && Number.isFinite(numeric) && numeric < minimum) {
                    issues.push({
                        code: 'below-minimum',
                        message: `Value is below minimum: ${table.tableKey}.${field}=${value}`,
                        tableKey: table.tableKey,
                        rowNumber: index + 4,
                        field,
                    });
                }
                if (maximum !== undefined && Number.isFinite(numeric) && numeric > maximum) {
                    issues.push({
                        code: 'above-maximum',
                        message: `Value is above maximum: ${table.tableKey}.${field}=${value}`,
                        tableKey: table.tableKey,
                        rowNumber: index + 4,
                        field,
                    });
                }

                if (schema.inField !== undefined) {
                    const allowed = row[schema.inField];
                    if (
                        Array.isArray(allowed) &&
                        allowed.length > 0 &&
                        !allowed.some((item) => String(item) === value)
                    ) {
                        issues.push({
                            code: 'value-not-allowed',
                            message: `Value is not allowed: ${table.tableKey}.${field}=${value}`,
                            tableKey: table.tableKey,
                            rowNumber: index + 4,
                            field,
                        });
                    }
                }
            }
        }
    }

    private validateUnique(
        table: TableValidationInput,
        fields: readonly string[],
        issues: ValidationIssue[],
    ): void {
        const seen = new Map<string, number>();
        for (let index = 0; index < table.rows.length; index += 1) {
            const row = table.rows[index];
            if (row === undefined) {
                continue;
            }

            const parts = fields.map((field) => String(row[field] ?? ''));
            const key = JSON.stringify(parts);
            const previous = seen.get(key);
            if (previous !== undefined) {
                issues.push({
                    code: 'duplicate-unique-key',
                    message: `Duplicate unique key: ${table.tableKey}(${fields.join(', ')})`,
                    tableKey: table.tableKey,
                    rowNumber: index + 4,
                    field: fields.join(','),
                });
                continue;
            }
            seen.set(key, index);
        }
    }
}

function numericField(
    row: Readonly<Record<string, unknown>>,
    field: string | undefined,
): number | undefined {
    if (field === undefined) {
        return undefined;
    }

    const value = Number(row[field]);
    return Number.isFinite(value) ? value : undefined;
}

function valuesOf(value: unknown): readonly string[] {
    if (Array.isArray(value)) {
        return value.map((item) => String(item).trim()).filter((item) => item.length > 0);
    }
    if (value === null || value === undefined) {
        return [];
    }
    return [String(value).trim()];
}
