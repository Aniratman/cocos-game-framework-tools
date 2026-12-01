export interface ConfigTableData {
    readonly tableKey: string;
    readonly rows: readonly Readonly<Record<string, unknown>>[];
    readonly schema: Readonly<Record<string, string>>;
}

export class ConfigTypeGenerator {
    public generate(tables: readonly ConfigTableData[]): string {
        return this.sorted(tables)
            .map((table) => this.generateTable(table))
            .join('\n\n');
    }

    public generateTableKeys(tables: readonly ConfigTableData[]): string {
        const keys = this.sorted(tables).map((table) => quote(table.tableKey));
        return `export const TABLE_KEYS = [\n${keys
            .map((key) => `    ${key},`)
            .join('\n')}\n] as const;\n\nexport type TableKey = (typeof TABLE_KEYS)[number];\n`;
    }

    public generateIdTypes(tables: readonly ConfigTableData[]): string {
        return `${this.sorted(tables)
            .map((table) => {
                const name = this.tableName(table);
                return `export type ${name}Id = string & { readonly __tableId: ${quote(table.tableKey)} };`;
            })
            .join('\n')}\n`;
    }

    public generateTableRegistry(tables: readonly ConfigTableData[]): string {
        const sorted = this.sorted(tables);
        const typeImports = sorted.map((table) => this.tableInterfaceName(table)).join(', ');
        const entries = sorted
            .map(
                (table) =>
                    `    readonly ${quote(table.tableKey)}: ${this.tableInterfaceName(table)};`,
            )
            .join('\n');
        return `import type { ${typeImports} } from './ConfigTypes';\n\nexport interface ConfigTableRegistry {\n${entries}\n}\n\nexport type ConfigTableKey = keyof ConfigTableRegistry;\n`;
    }

    private generateTable(table: ConfigTableData): string {
        const tableName = this.tableInterfaceName(table);
        const fields = Object.entries(table.schema)
            .map(([field, type]) => `    readonly ${field}: ${mapType(type)};`)
            .join('\n');
        return `export interface ${tableName} {\n${fields}\n}`;
    }

    private sorted(tables: readonly ConfigTableData[]): ConfigTableData[] {
        return [...tables].sort((left, right) => left.tableKey.localeCompare(right.tableKey));
    }

    private tableName(table: ConfigTableData): string {
        return table.tableKey.split('.').at(-1) ?? 'Unknown';
    }

    private tableInterfaceName(table: ConfigTableData): string {
        return `${this.tableName(table)}Config`;
    }
}

function quote(value: string): string {
    return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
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
