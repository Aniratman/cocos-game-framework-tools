export interface TableValidationInput {
    readonly tableKey: string;
    readonly rows: readonly Readonly<Record<string, unknown>>[];
    readonly schema: Readonly<Record<string, string>>;
}

export interface ValidationIssue {
    readonly code: string;
    readonly message: string;
    readonly tableKey: string;
    readonly rowNumber: number;
    readonly field: string;
}

export interface ValidationReport {
    readonly ok: boolean;
    readonly issues: readonly ValidationIssue[];
}

export class ReferenceValidator {
    public validate(tables: readonly TableValidationInput[]): ValidationReport {
        const ids = new Map<string, Set<string>>();
        for (const table of tables) {
            const tableIds = new Set<string>();
            for (const row of table.rows) {
                const id = row.id;
                if (typeof id === 'string' && id.length > 0) {
                    tableIds.add(id);
                }
            }
            ids.set(table.tableKey, tableIds);
        }

        const issues: ValidationIssue[] = [];
        for (const table of tables) {
            for (const [field, type] of Object.entries(table.schema)) {
                if (!type.startsWith('ref:')) {
                    continue;
                }

                const rawTarget = type.slice(4);
                const targetTable = rawTarget.endsWith('[]') ? rawTarget.slice(0, -2) : rawTarget;
                const targetIds = ids.get(targetTable);
                for (let index = 0; index < table.rows.length; index += 1) {
                    const row = table.rows[index];
                    if (row === undefined) {
                        continue;
                    }

                    const value = row[field];
                    const references = Array.isArray(value) ? value : [value];
                    for (const reference of references) {
                        if (
                            typeof reference === 'string' &&
                            reference.length > 0 &&
                            (targetIds === undefined || !targetIds.has(reference))
                        ) {
                            issues.push({
                                code: 'missing-reference',
                                message: `引用不存在：${targetTable}.${reference}`,
                                tableKey: table.tableKey,
                                rowNumber: index + 4,
                                field,
                            });
                        }
                    }
                }
            }
        }

        return {
            ok: issues.length === 0,
            issues,
        };
    }
}
