import { AssetCodeCodec } from './AssetCodeCodec.js';
import { AssetCodeLayout } from './AssetCodeLayout.js';
import { AssetCodeRegistry } from './AssetCodeRegistry.js';

export interface AssetCodeDefinition {
    readonly key: string;
    readonly domain: number;
    readonly kind: number;
}

export interface AssetCodeAllocationResult {
    readonly codes: ReadonlyMap<string, number>;
    readonly registry: AssetCodeRegistry;
}

export class AssetCodeAllocator {
    private readonly codec = new AssetCodeCodec(AssetCodeLayout.Version1);

    public allocate(
        registry: AssetCodeRegistry,
        definitions: readonly AssetCodeDefinition[],
    ): AssetCodeAllocationResult {
        const codes = new Map<string, number>();
        const entries = [...registry.assets];
        const used = new Set(entries.map((entry) => entry.code));

        for (const definition of definitions) {
            const existing = entries.find((entry) => entry.key === definition.key);
            if (existing !== undefined) {
                const parts = this.codec.unpack(existing.code);
                if (parts.domain !== definition.domain || parts.kind !== definition.kind) {
                    throw new Error(`资产分类变更需要显式迁移：${definition.key}`);
                }
                codes.set(definition.key, existing.code);
                continue;
            }

            let maxSerial = 0;
            for (const entry of entries) {
                const parts = this.codec.unpack(entry.code);
                if (parts.domain === definition.domain && parts.kind === definition.kind) {
                    maxSerial = Math.max(maxSerial, parts.serial);
                }
            }

            const code = this.codec.pack({
                layoutVersion: AssetCodeLayout.Version1.layoutVersion,
                domain: definition.domain,
                kind: definition.kind,
                serial: maxSerial + 1,
            });
            if (used.has(code)) {
                throw new Error(`资产编号分配冲突：${definition.key}`);
            }

            used.add(code);
            entries.push({
                key: definition.key,
                code,
                status: 'active',
            });
            codes.set(definition.key, code);
        }

        return {
            codes,
            registry: registry.withEntries(entries),
        };
    }
}
