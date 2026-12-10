export type AssetCodeStatus = 'active' | 'retired';

export interface AssetCodeEntry {
    readonly key: string;
    readonly code: number;
    readonly status: AssetCodeStatus;
}

export interface AssetCodeRegistryData {
    readonly version: number;
    readonly assets: readonly AssetCodeEntry[];
}

export class AssetCodeRegistry {
    private constructor(
        public readonly version: number,
        public readonly assets: readonly AssetCodeEntry[],
    ) {}

    public static fromJson(value: unknown): AssetCodeRegistry {
        if (value === null || typeof value !== 'object') {
            throw new Error('资产编号注册表必须是对象');
        }

        const record = value as Record<string, unknown>;
        const assets = record.assets;
        if (typeof record.version !== 'number' || !Array.isArray(assets)) {
            throw new Error('资产编号注册表字段不完整');
        }

        return new AssetCodeRegistry(
            record.version,
            assets.map((entry) => {
                if (
                    entry === null ||
                    typeof entry !== 'object' ||
                    typeof (entry as Record<string, unknown>).key !== 'string' ||
                    typeof (entry as Record<string, unknown>).code !== 'number' ||
                    ((entry as Record<string, unknown>).status !== 'active' &&
                        (entry as Record<string, unknown>).status !== 'retired')
                ) {
                    throw new Error('资产编号记录非法');
                }

                const typed = entry as AssetCodeEntry;
                return Object.freeze({
                    key: typed.key,
                    code: typed.code >>> 0,
                    status: typed.status,
                });
            }),
        );
    }

    public find(key: string): AssetCodeEntry | undefined {
        return this.assets.find((entry) => entry.key === key);
    }

    public withEntries(entries: readonly AssetCodeEntry[]): AssetCodeRegistry {
        return new AssetCodeRegistry(this.version, entries);
    }
}
