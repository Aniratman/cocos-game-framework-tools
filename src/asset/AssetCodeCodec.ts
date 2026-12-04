import type { AssetCodeLayoutDefinition } from './AssetCodeLayout.js';

export interface AssetCodeParts {
    readonly layoutVersion: number;
    readonly domain: number;
    readonly kind: number;
    readonly serial: number;
}

export class AssetCodeCodec {
    private readonly versionShift: number;
    private readonly domainShift: number;
    private readonly kindShift: number;
    private readonly versionMask: number;
    private readonly domainMask: number;
    private readonly kindMask: number;
    private readonly serialMask: number;

    public constructor(private readonly layout: AssetCodeLayoutDefinition) {
        this.versionShift = layout.domainBits + layout.kindBits + layout.serialBits;
        this.domainShift = layout.kindBits + layout.serialBits;
        this.kindShift = layout.serialBits;
        this.versionMask = bitMask(layout.versionBits);
        this.domainMask = bitMask(layout.domainBits);
        this.kindMask = bitMask(layout.kindBits);
        this.serialMask = bitMask(layout.serialBits);
    }

    public pack(parts: AssetCodeParts): number {
        this.assertRange(parts.layoutVersion, this.versionMask);
        this.assertRange(parts.domain, this.domainMask);
        this.assertRange(parts.kind, this.kindMask);
        this.assertRange(parts.serial, this.serialMask);

        return (
            ((parts.layoutVersion << this.versionShift) |
                (parts.domain << this.domainShift) |
                (parts.kind << this.kindShift) |
                parts.serial) >>>
            0
        );
    }

    public unpack(code: number): AssetCodeParts {
        if (!Number.isInteger(code) || code < 0 || code > 0xffffffff) {
            throw new Error('AssetCode 必须是 32 位无符号整数');
        }

        return {
            layoutVersion: (code >>> this.versionShift) & this.versionMask,
            domain: (code >>> this.domainShift) & this.domainMask,
            kind: (code >>> this.kindShift) & this.kindMask,
            serial: code & this.serialMask,
        };
    }

    private assertRange(value: number, max: number): void {
        if (!Number.isInteger(value) || value < 0 || value > max) {
            throw new Error('AssetCode 位域字段越界');
        }
    }
}

function bitMask(bits: number): number {
    return (1 << bits) - 1;
}
