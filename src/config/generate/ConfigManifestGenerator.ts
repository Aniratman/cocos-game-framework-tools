import { createHash } from 'node:crypto';

import { constantObject } from '../ConstantTable';

import type { ConfigTableData } from './ConfigTypeGenerator';

export class ConfigManifestGenerator {
    public generate(tables: readonly ConfigTableData[]): string {
        const entries = [...tables]
            .sort((left, right) => left.tableKey.localeCompare(right.tableKey))
            .map((table) => ({
                tableKey: table.tableKey,
                hash: createHash('sha256')
                    .update(
                        JSON.stringify(
                            table.constants === undefined
                                ? table.rows
                                : constantObject(table.rows, table.constants),
                        ),
                    )
                    .digest('hex'),
            }));

        return `${JSON.stringify({ version: 1, tables: entries }, null, 4)}\n`;
    }
}
