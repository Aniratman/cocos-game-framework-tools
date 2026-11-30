export type CellConversionResult =
    | { readonly ok: true; readonly value: unknown }
    | { readonly ok: false; readonly message: string };

export class CellConverter {
    public convert(type: string, value: unknown): CellConversionResult {
        try {
            return {
                ok: true,
                value: this.convertRequired(type, value),
            };
        } catch (error: unknown) {
            return {
                ok: false,
                message: error instanceof Error ? error.message : '转换失败',
            };
        }
    }

    private convertRequired(type: string, value: unknown): unknown {
        if (type === 'string' || type.startsWith('ref:') || type.startsWith('asset:')) {
            return String(value).trim();
        }

        if (type === 'int') {
            const parsed = Number(value);
            if (!Number.isInteger(parsed)) {
                throw new Error('不是合法整数');
            }
            return parsed;
        }

        if (type === 'number') {
            const parsed = Number(value);
            if (!Number.isFinite(parsed)) {
                throw new Error('不是合法数字');
            }
            return parsed;
        }

        if (type === 'bool') {
            const normalized = String(value).trim().toUpperCase();
            if (normalized !== 'TRUE' && normalized !== 'FALSE') {
                throw new Error('不是合法布尔值');
            }
            return normalized === 'TRUE';
        }

        if (type === 'int[]') {
            return this.splitArray(value).map((item) => {
                const parsed = Number(item);
                if (!Number.isInteger(parsed)) {
                    throw new Error('数组中包含非法整数');
                }
                return parsed;
            });
        }

        if (type === 'string[]') {
            return this.splitArray(value);
        }

        throw new Error(`不支持的字段类型：${type}`);
    }

    private splitArray(value: unknown): string[] {
        return String(value)
            .split(',')
            .map((item) => item.trim())
            .filter((item) => item.length > 0);
    }
}
