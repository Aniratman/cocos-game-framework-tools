export type ConfigEnumValue = string | number;

export interface ConfigEnumMember {
    readonly key: string;
    readonly value: ConfigEnumValue;
    readonly comment: string;
}

export interface ConfigEnumDefinition {
    readonly name: string;
    readonly comment: string;
    readonly members: readonly ConfigEnumMember[];
}

export type ConfigEnums = Readonly<Record<string, ConfigEnumDefinition>>;

export interface ConfigEnumType {
    readonly name: string;
    readonly isArray: boolean;
}

export function parseConfigEnumType(type: string): ConfigEnumType | undefined {
    const normalized = type.trim();
    const isArray = normalized.endsWith('[]');
    const baseType = isArray ? normalized.slice(0, -2).trim() : normalized;
    if (!baseType.startsWith('enum:')) {
        return undefined;
    }

    const name = baseType.slice('enum:'.length).trim();
    if (name.length === 0) {
        throw new Error('Enum type must include an enum name');
    }
    return { name, isArray };
}
