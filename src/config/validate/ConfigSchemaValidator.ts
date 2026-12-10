import type { ConstantTableSchema } from '../ConstantTable';
import { parseConfigEnumType } from '../enums/ConfigEnum';
import type { ConfigEnums, ConfigEnumType } from '../enums/ConfigEnum';

import type { TableValidationInput, ValidationIssue, ValidationReport } from './ReferenceValidator';

export interface ConfigFieldSchema {
    readonly type?: string;
    readonly enum?: readonly string[];
    readonly ref?: string;
    readonly integer?: boolean;
    readonly min?: number;
    readonly max?: number;
    readonly minField?: string;
    readonly maxField?: string;
    readonly inField?: string;
    readonly properties?: Readonly<Record<string, ConfigFieldSchema>>;
    readonly required?: readonly string[];
}

export interface ConfigTableSchema {
    readonly constants?: ConstantTableSchema;
    readonly fields?: Readonly<Record<string, ConfigFieldSchema>>;
    readonly unique?: readonly (readonly string[])[];
}

export type ConfigSchemas = Readonly<Record<string, ConfigTableSchema>>;

export class ConfigSchemaValidator {
    public validate(
        tables: readonly TableValidationInput[],
        schemas: ConfigSchemas,
        enums: ConfigEnums = {},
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

            for (const [field, type] of Object.entries(table.schema)) {
                this.validateEnumTypeReference(tableKey, field, type, enums, issues);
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

                this.validateNestedEnumTypes(table.tableKey, field, fieldSchema, enums, issues);
                this.validateField(
                    table,
                    field,
                    fieldSchema,
                    tableIds,
                    enums,
                    issues,
                    schema.constants?.valueField === field,
                );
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
        enums: ConfigEnums,
        issues: ValidationIssue[],
        constantValue: boolean,
    ): void {
        for (let index = 0; index < table.rows.length; index += 1) {
            const row = table.rows[index];
            if (row === undefined) {
                continue;
            }

            const fieldValue = row[field];
            if (schema.properties !== undefined) {
                this.validateObjectField(
                    fieldValue,
                    schema,
                    table.tableKey,
                    index + 4,
                    field,
                    table.schema[field],
                    tableIds,
                    enums,
                    issues,
                );
                continue;
            }

            const validateNumeric =
                !constantValue ||
                typeof fieldValue === 'number' ||
                (Array.isArray(fieldValue) && typeof fieldValue[0] === 'number');
            for (const value of valuesOf(fieldValue)) {
                this.validateTopLevelScalar(
                    table,
                    field,
                    schema,
                    row,
                    value,
                    index + 4,
                    tableIds,
                    enums,
                    issues,
                    validateNumeric,
                );
            }
        }
    }

    private validateTopLevelScalar(
        table: TableValidationInput,
        field: string,
        schema: ConfigFieldSchema,
        row: Readonly<Record<string, unknown>>,
        value: string,
        rowNumber: number,
        tableIds: ReadonlyMap<string, ReadonlySet<string>>,
        enums: ConfigEnums,
        issues: ValidationIssue[],
        validateNumeric: boolean,
    ): void {
        if (value === '') {
            return;
        }

        this.validateEnumAndReference(
            table.tableKey,
            field,
            value,
            schema,
            tableIds,
            enums,
            rowNumber,
            issues,
        );
        const fieldType = table.schema[field];
        this.validateRegisteredEnumValue(
            fieldType === undefined ? undefined : parseConfigEnumType(fieldType),
            table.tableKey,
            field,
            value,
            enums,
            rowNumber,
            issues,
        );

        if (validateNumeric) {
            this.validateRange(
                table.tableKey,
                field,
                value,
                Number(value),
                schema.min ?? numericField(row, schema.minField),
                schema.max ?? numericField(row, schema.maxField),
                schema.integer === true,
                rowNumber,
                issues,
            );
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
                    rowNumber,
                    field,
                });
            }
        }
    }

    private validateEnumAndReference(
        tableKey: string,
        field: string,
        value: string,
        schema: ConfigFieldSchema,
        tableIds: ReadonlyMap<string, ReadonlySet<string>>,
        enums: ConfigEnums,
        rowNumber: number,
        issues: ValidationIssue[],
    ): void {
        if (schema.enum !== undefined && !schema.enum.includes(value)) {
            issues.push({
                code: 'invalid-enum-value',
                message: `Invalid enum value: ${tableKey}.${field}=${value}`,
                tableKey,
                rowNumber,
                field,
            });
        }

        if (schema.ref !== undefined && !tableIds.get(schema.ref)?.has(value)) {
            issues.push({
                code: 'missing-reference',
                message: `Missing reference: ${schema.ref}.${value}`,
                tableKey,
                rowNumber,
                field,
            });
        }
    }

    private validateNestedEnumTypes(
        tableKey: string,
        field: string,
        schema: ConfigFieldSchema,
        enums: ConfigEnums,
        issues: ValidationIssue[],
    ): void {
        if (schema.type !== undefined) {
            this.validateEnumTypeReference(tableKey, field, schema.type, enums, issues);
        }

        for (const [property, propertySchema] of Object.entries(schema.properties ?? {})) {
            this.validateNestedEnumTypes(
                tableKey,
                `${field}.${property}`,
                propertySchema,
                enums,
                issues,
            );
        }
    }

    private validateEnumTypeReference(
        tableKey: string,
        field: string,
        type: string,
        enums: ConfigEnums,
        issues: ValidationIssue[],
    ): void {
        const enumType = parseConfigEnumType(type);
        if (enumType !== undefined && enums[enumType.name] === undefined) {
            issues.push({
                code: 'missing-enum',
                message: `Enum does not exist: ${enumType.name}`,
                tableKey,
                rowNumber: 0,
                field,
            });
        }
    }

    private validateRange(
        tableKey: string,
        field: string,
        value: string,
        numeric: number,
        minimum: number | undefined,
        maximum: number | undefined,
        integer: boolean,
        rowNumber: number,
        issues: ValidationIssue[],
    ): void {
        if (integer && !Number.isSafeInteger(numeric)) {
            issues.push({
                code: 'invalid-integer',
                message: `Expected a safe integer: ${tableKey}.${field}=${value}`,
                tableKey,
                rowNumber,
                field,
            });
        }
        if (minimum !== undefined && Number.isFinite(numeric) && numeric < minimum) {
            issues.push({
                code: 'below-minimum',
                message: `Value is below minimum: ${tableKey}.${field}=${value}`,
                tableKey,
                rowNumber,
                field,
            });
        }
        if (maximum !== undefined && Number.isFinite(numeric) && numeric > maximum) {
            issues.push({
                code: 'above-maximum',
                message: `Value is above maximum: ${tableKey}.${field}=${value}`,
                tableKey,
                rowNumber,
                field,
            });
        }
    }

    private validateObjectField(
        value: unknown,
        schema: ConfigFieldSchema,
        tableKey: string,
        rowNumber: number,
        field: string,
        rawType: string | undefined,
        tableIds: ReadonlyMap<string, ReadonlySet<string>>,
        enums: ConfigEnums,
        issues: ValidationIssue[],
    ): void {
        if ((schema.type ?? rawType)?.endsWith('[]') === true) {
            if (!Array.isArray(value)) {
                issues.push({
                    code: 'invalid-object-value',
                    message: `Object array field must contain an array: ${tableKey}.${field}`,
                    tableKey,
                    rowNumber,
                    field,
                });
                return;
            }
            for (const item of value) {
                this.validateObject(
                    item,
                    schema,
                    tableKey,
                    rowNumber,
                    field,
                    tableIds,
                    enums,
                    issues,
                );
            }
            return;
        }

        this.validateObject(value, schema, tableKey, rowNumber, field, tableIds, enums, issues);
    }

    private validateObject(
        value: unknown,
        schema: ConfigFieldSchema,
        tableKey: string,
        rowNumber: number,
        field: string,
        tableIds: ReadonlyMap<string, ReadonlySet<string>>,
        enums: ConfigEnums,
        issues: ValidationIssue[],
    ): void {
        if (!isRecord(value)) {
            issues.push({
                code: 'invalid-object-value',
                message: `Object field must contain an object: ${tableKey}.${field}`,
                tableKey,
                rowNumber,
                field,
            });
            return;
        }

        for (const required of schema.required ?? []) {
            if (!(required in value) || value[required] === undefined || value[required] === '') {
                issues.push({
                    code: 'missing-object-field',
                    message: `Missing object field: ${tableKey}.${field}.${required}`,
                    tableKey,
                    rowNumber,
                    field: `${field}.${required}`,
                });
            }
        }

        for (const [property, propertySchema] of Object.entries(schema.properties ?? {})) {
            const propertyValue = value[property];
            if (propertyValue === undefined) {
                continue;
            }
            this.validateNestedValue(
                propertyValue,
                propertySchema,
                tableKey,
                rowNumber,
                `${field}.${property}`,
                tableIds,
                enums,
                issues,
            );
        }
    }

    private validateNestedValue(
        value: unknown,
        schema: ConfigFieldSchema,
        tableKey: string,
        rowNumber: number,
        field: string,
        tableIds: ReadonlyMap<string, ReadonlySet<string>>,
        enums: ConfigEnums,
        issues: ValidationIssue[],
    ): void {
        if (schema.properties !== undefined) {
            this.validateObjectField(
                value,
                schema,
                tableKey,
                rowNumber,
                field,
                schema.type,
                tableIds,
                enums,
                issues,
            );
            return;
        }

        if (schema.type?.endsWith('[]') === true) {
            if (!Array.isArray(value)) {
                this.addNestedTypeIssue(tableKey, rowNumber, field, value, schema.type, issues);
                return;
            }
            const itemType = schema.type.slice(0, -2).trim();
            for (const item of value) {
                this.validateNestedScalar(
                    item,
                    schema,
                    itemType,
                    tableKey,
                    rowNumber,
                    field,
                    tableIds,
                    enums,
                    issues,
                );
            }
            return;
        }

        this.validateNestedScalar(
            value,
            schema,
            schema.type,
            tableKey,
            rowNumber,
            field,
            tableIds,
            enums,
            issues,
        );
    }

    private validateNestedScalar(
        value: unknown,
        schema: ConfigFieldSchema,
        type: string | undefined,
        tableKey: string,
        rowNumber: number,
        field: string,
        tableIds: ReadonlyMap<string, ReadonlySet<string>>,
        enums: ConfigEnums,
        issues: ValidationIssue[],
    ): void {
        if (type !== undefined && !matchesNestedType(value, type, enums)) {
            this.addNestedTypeIssue(tableKey, rowNumber, field, value, type, issues);
            return;
        }

        const stringValue = String(value).trim();
        if (stringValue === '') {
            return;
        }

        this.validateEnumAndReference(
            tableKey,
            field,
            stringValue,
            schema,
            tableIds,
            enums,
            rowNumber,
            issues,
        );
        this.validateRegisteredEnumValue(
            type === undefined ? undefined : parseConfigEnumType(type),
            tableKey,
            field,
            stringValue,
            enums,
            rowNumber,
            issues,
        );
        this.validateRange(
            tableKey,
            field,
            stringValue,
            Number(stringValue),
            schema.min,
            schema.max,
            schema.integer === true,
            rowNumber,
            issues,
        );
    }

    private validateRegisteredEnumValue(
        enumType: ConfigEnumType | undefined,
        tableKey: string,
        field: string,
        value: string,
        enums: ConfigEnums,
        rowNumber: number,
        issues: ValidationIssue[],
    ): void {
        if (enumType === undefined) {
            return;
        }
        const definition = enums[enumType.name];
        if (definition === undefined) {
            return;
        }
        if (!definition.members.some((member) => String(member.value) === value)) {
            issues.push({
                code: 'invalid-enum-value',
                message: `Invalid enum value: ${tableKey}.${field}=${value}`,
                tableKey,
                rowNumber,
                field,
            });
        }
    }

    private addNestedTypeIssue(
        tableKey: string,
        rowNumber: number,
        field: string,
        value: unknown,
        type: string,
        issues: ValidationIssue[],
    ): void {
        issues.push({
            code: 'invalid-nested-type',
            message: `Nested value type mismatch: ${tableKey}.${field} expected ${type}, received ${typeof value}`,
            tableKey,
            rowNumber,
            field,
        });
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

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function matchesNestedType(value: unknown, type: string, enums: ConfigEnums): boolean {
    const enumType = parseConfigEnumType(type);
    if (enumType !== undefined) {
        const definition = enums[enumType.name];
        return (
            definition === undefined ||
            definition.members.some((member) => typeof member.value === typeof value)
        );
    }
    if (type === 'string' || type.startsWith('ref:') || type.startsWith('asset:')) {
        return typeof value === 'string';
    }
    if (type === 'number') {
        return typeof value === 'number' && Number.isFinite(value);
    }
    if (type === 'bool') {
        return typeof value === 'boolean';
    }
    if (type === 'object') {
        return isRecord(value);
    }
    return false;
}
