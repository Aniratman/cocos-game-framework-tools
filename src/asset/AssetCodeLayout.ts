export interface AssetCodeLayoutDefinition {
    readonly layoutVersion: number;
    readonly versionBits: number;
    readonly domainBits: number;
    readonly kindBits: number;
    readonly serialBits: number;
}

export const AssetCodeLayout = {
    Version1: {
        layoutVersion: 1,
        versionBits: 4,
        domainBits: 4,
        kindBits: 6,
        serialBits: 18,
    },
} as const satisfies Record<string, AssetCodeLayoutDefinition>;
