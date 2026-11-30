export class TableJsonGenerator {
    public generate(rows: readonly Readonly<Record<string, unknown>>[]): string {
        const sorted = [...rows].sort((left, right) =>
            String(left.id ?? '').localeCompare(String(right.id ?? '')),
        );
        return `${JSON.stringify(sorted, null, 4)}\n`;
    }
}
