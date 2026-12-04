import { createHash } from 'node:crypto';

import type { ConfigTableData } from './ConfigTypeGenerator.js';

export class ConfigManifestGenerator {
    public generate(tables: readonly ConfigTableData[]): string {
        const entries = [...tables]
            .sort((left, right) => left.tableKey.localeCompare(right.tableKey))
            .map((table) => ({
                tableKey: table.tableKey,
                hash: createHash('sha256').update(JSON.stringify(table.rows)).digest('hex'),
            }));

        return `${JSON.stringify({ version: 1, tables: entries }, null, 4)}\n`;
    }
}
