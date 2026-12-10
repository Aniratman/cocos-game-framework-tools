export interface ConstantTableSchema {
    readonly typeField: string;
    readonly valueField: string;
    readonly metadata: readonly string[];
    readonly optionsField?: string;
}

type ConstantScalarType = 'string' | 'number' | 'bool';

export type ConstantValueType = ConstantScalarType | `${ConstantScalarType}[]`;

export function constantValueType(value: unknown): ConstantValueType {
    if (
        value === 'string' ||
        value === 'number' ||
        value === 'bool' ||
        value === 'string[]' ||
        value === 'number[]' ||
        value === 'bool[]'
    ) {
        return value;
    }
    throw new Error(
        `Expected constant type string, number, bool or an array of these, received ${String(value)}`,
    );
}

export function constantColumnType(
    constants: ConstantTableSchema,
    valueType: ConstantValueType,
    field: string,
    declaredType: string,
): string {
    if (field === constants.valueField) {
        return valueType;
    }
    if (field === constants.optionsField) {
        return valueType.endsWith('[]') ? valueType : `${valueType}[]`;
    }
    return declaredType;
}

export function constantRows(
    rows: readonly Readonly<Record<string, unknown>>[],
): readonly Readonly<Record<string, unknown>>[] {
    return [...rows].sort((left, right) => String(left.id).localeCompare(String(right.id)));
}

export function constantObject(
    rows: readonly Readonly<Record<string, unknown>>[],
    constants: ConstantTableSchema,
): Readonly<Record<string, unknown>> {
    const fields = [constants.valueField, ...constants.metadata];
    return Object.fromEntries(
        constantRows(rows).map((row) => [
            String(row.id),
            constants.metadata.length === 0
                ? row[constants.valueField]
                : Object.fromEntries(fields.map((field) => [field, row[field]])),
        ]),
    );
}
