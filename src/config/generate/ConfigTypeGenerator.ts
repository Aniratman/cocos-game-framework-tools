export interface ConfigTableData {
    readonly tableKey: string;
    readonly rows: readonly Readonly<Record<string, unknown>>[];
    readonly schema: Readonly<Record<string, string>>;
}

export class ConfigTypeGenerator {
    public generate(tables: readonly ConfigTableData[]): string {
        return [...tables]
            .sort((left, right) => left.tableKey.localeCompare(right.tableKey))
            .map((table) => this.generateTable(table))
            .join('\n\n');
    }

    private generateTable(table: ConfigTableData): string {
        const tableName = table.tableKey.split('.').at(-1) ?? 'Unknown';
        const fields = Object.entries(table.schema)
            .map(([field, type]) => `    readonly ${field}: ${mapType(type)};`)
            .join('\n');
        return `export interface ${tableName}Config {\n${fields}\n}`;
    }
}

function mapType(type: string): string {
    if (type === 'int' || type === 'number') {
        return 'number';
    }

    if (type === 'bool') {
        return 'boolean';
    }

    if (type === 'int[]') {
        return 'readonly number[]';
    }

    if (type === 'string[]') {
        return 'readonly string[]';
    }

    return 'string';
}
