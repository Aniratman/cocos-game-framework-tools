import { constantObject } from '../ConstantTable';
import type { ConstantTableSchema } from '../ConstantTable';

export class TableJsonGenerator {
    public generate(
        rows: readonly Readonly<Record<string, unknown>>[],
        constants?: ConstantTableSchema,
    ): string {
        if (constants !== undefined) {
            return `${JSON.stringify(constantObject(rows, constants), null, 4)}\n`;
        }
        const sorted = [...rows].sort((left, right) =>
            String(left.id ?? '').localeCompare(String(right.id ?? '')),
        );
        return `${JSON.stringify(sorted, null, 4)}\n`;
    }
}
