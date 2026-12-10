import { parseConfigEnumType } from '../enums/ConfigEnum';
import type { ConfigEnums } from '../enums/ConfigEnum';

export type CellConversionResult =
    | { readonly ok: true; readonly value: unknown }
    | { readonly ok: false; readonly message: string };

export class CellConverter {
    public constructor(private readonly enums: ConfigEnums = {}) {}

    public convert(type: string, value: unknown): CellConversionResult {
        try {
            return {
                ok: true,
                value: this.convertRequired(type.trim(), value),
            };
        } catch (error: unknown) {
            return {
                ok: false,
                message: error instanceof Error ? error.message : 'Cell conversion failed',
            };
        }
    }

    private convertRequired(type: string, value: unknown): unknown {
        if (type.endsWith('[]')) {
            return this.convertArray(type.slice(0, -2).trim(), value);
        }

        const enumType = parseConfigEnumType(type);
        if (enumType !== undefined) {
            return this.convertEnumValue(enumType.name, value);
        }

        if (type === 'string' || type.startsWith('ref:') || type.startsWith('asset:')) {
            return isEmpty(value) ? '' : String(value).trim();
        }

        if (type === 'number') {
            return this.convertNumber(value);
        }

        if (type === 'bool') {
            if (isEmpty(value)) {
                return false;
            }
            if (typeof value === 'boolean') {
                return value;
            }
            const normalized = String(value).trim().toLowerCase();
            if (normalized === 'true' || normalized === '1' || normalized === 'yes') {
                return true;
            }
            if (normalized === 'false' || normalized === '0' || normalized === 'no') {
                return false;
            }
            throw new Error('Expected a boolean');
        }

        if (type === 'object') {
            return isEmpty(value) ? {} : parseObject(value);
        }

        throw new Error(`Unsupported field type: ${type}`);
    }

    private convertEnumValue(enumName: string, value: unknown): unknown {
        if (isEmpty(value)) {
            throw new Error(`Enum fields must not be empty: ${enumName}`);
        }
        const definition = this.enums[enumName];
        if (definition === undefined) {
            throw new Error(`Unknown enum: ${enumName}`);
        }

        const rawValue = String(value).trim();
        const member = definition.members.find(
            (item) => item.key === rawValue || String(item.value) === rawValue,
        );
        if (member === undefined) {
            throw new Error(`Invalid enum value: ${enumName}=${rawValue}`);
        }
        return member.value;
    }

    private convertArray(baseType: string, value: unknown): readonly unknown[] {
        if (isEmpty(value)) {
            return [];
        }

        const items = Array.isArray(value) ? value : splitArray(value, baseType === 'object');
        const scalar = baseType === 'string' || baseType === 'number' || baseType === 'bool';
        if (scalar && items.some((item) => item !== null && typeof item === 'object')) {
            throw new Error(`Expected scalar elements in ${baseType}[]`);
        }
        return items.map((item) => this.convertRequired(baseType, item));
    }

    private convertNumber(value: unknown): number {
        if (isEmpty(value)) {
            throw new Error('Number fields must not be empty');
        }
        const parsed = Number(value);
        if (!Number.isFinite(parsed)) {
            throw new Error('Expected a finite number');
        }
        return parsed;
    }
}

function splitArray(value: unknown, preserveCommas: boolean): readonly unknown[] {
    if (typeof value !== 'string') {
        return [value];
    }

    const text = value.trim();
    if (text.startsWith('[') && text.endsWith(']')) {
        try {
            const parsed: unknown = JSON.parse(text);
            if (Array.isArray(parsed)) {
                return parsed;
            }
        } catch {
            // Fall back to delimiter parsing for hand-written arrays.
        }
    }

    const delimiter = preserveCommas ? /[;|]/u : /[,;|]/u;
    return text
        .split(delimiter)
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
}

function parseObject(value: unknown): Readonly<Record<string, unknown>> {
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        return value as Readonly<Record<string, unknown>>;
    }
    if (typeof value !== 'string') {
        throw new Error('Expected an object or JSON object string');
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(value);
    } catch {
        throw new Error('Invalid JSON object');
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Expected a JSON object');
    }
    return parsed as Readonly<Record<string, unknown>>;
}

function isEmpty(value: unknown): boolean {
    return (
        value === null || value === undefined || (typeof value === 'string' && value.trim() === '')
    );
}
