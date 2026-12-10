import type { CocosAssetPaths } from '../asset/CocosAssetPaths';

import type { ConfigTableData } from './generate/ConfigTypeGenerator';

const routes = [
    {
        sheet: 'UiRoute',
        key: 'key',
        path: 'prefab',
        assetKind: 'prefabs',
        fields: { key: 'string', bundle: 'string', prefab: 'string', allowDuplicate: 'bool' },
        fileName: 'UiRoutes.ts',
        typeName: 'UiRouteKey',
    },
    {
        sheet: 'AudioRoute',
        key: 'cueId',
        path: 'path',
        assetKind: 'audio',
        fields: {
            cueId: 'string',
            bundle: 'string',
            path: 'string',
            maxConcurrent: 'number',
            volumeGroup: 'string',
        },
        fileName: 'AudioRoutes.ts',
        typeName: 'AudioCueKey',
    },
] as const;

type RouteDefinition = (typeof routes)[number];

function matches(tableKey: string, route: RouteDefinition): boolean {
    return tableKey.endsWith('.' + route.sheet);
}

export function assetRouteKeyField(tableKey: string): string {
    return routes.find((route) => matches(tableKey, route))?.key ?? 'id';
}

export function validateAssetRoutes(
    tables: readonly ConfigTableData[],
    assets: CocosAssetPaths,
): void {
    for (const table of tables) {
        const route = routes.find((candidate) => matches(table.tableKey, candidate));
        if (route === undefined) {
            continue;
        }
        const fields = Object.entries(route.fields);
        if (
            Object.keys(table.schema).length !== fields.length ||
            fields.some(([key, type]) => table.schema[key] !== type)
        ) {
            throw new Error(
                table.tableKey + ' must match fields: ' + fields.map(([key]) => key).join(', '),
            );
        }
        const paths = new Set(
            assets[route.assetKind].map(({ bundle, path }) => JSON.stringify([bundle, path])),
        );
        for (const row of table.rows) {
            if (
                route.sheet === 'AudioRoute' &&
                (typeof row.maxConcurrent !== 'number' ||
                    !Number.isSafeInteger(row.maxConcurrent) ||
                    row.maxConcurrent < 1)
            ) {
                throw new Error(
                    `${table.tableKey} [${String(row.cueId)}] field maxConcurrent: expected a positive integer`,
                );
            }
            if (!paths.has(JSON.stringify([row.bundle, row[route.path]]))) {
                throw new Error(
                    `${table.tableKey} [${String(row[route.key])}] field ${route.path}: unknown ${String(row.bundle)}/${String(row[route.path])}`,
                );
            }
        }
    }
}

export function generateAssetRouteTypes(tables: readonly ConfigTableData[]): readonly {
    readonly fileName: string;
    readonly content: string;
}[] {
    return routes.flatMap((route) => {
        const matching = tables
            .filter(({ tableKey }) => matches(tableKey, route))
            .sort((left, right) => left.tableKey.localeCompare(right.tableKey));
        if (matching.length === 0) {
            return [];
        }
        const keysByTable = matching.map(({ tableKey, rows }) => ({
            tableKey,
            keys: [...new Set(rows.map((row) => JSON.stringify(row[route.key])))],
        }));
        const byTable = `${route.typeName}ByTable`;
        const entries = keysByTable
            .map(
                ({ tableKey, keys: tableKeys }) =>
                    `    readonly ${JSON.stringify(tableKey)}: ${tableKeys.join(' | ') || 'never'};`,
            )
            .join('\n');
        const content = `export interface ${byTable} {\n${entries}\n}\n\nexport type ${route.typeName} = ${byTable}[keyof ${byTable}];\n`;
        return [{ fileName: route.fileName, content }];
    });
}
