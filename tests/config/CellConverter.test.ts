import { describe, expect, it } from 'vitest';

import { CellConverter } from '../../src/config/validate/CellConverter';

describe('单元格转换', () => {
    it('转换基础类型和数组', () => {
        const converter = new CellConverter();

        expect(converter.convert('bool', 'TRUE')).toEqual({ ok: true, value: true });
        expect(converter.convert('int[]', '1,2,3')).toEqual({ ok: true, value: [1, 2, 3] });
        expect(converter.convert('number', '1.5')).toEqual({ ok: true, value: 1.5 });
    });

    it('拒绝非法整数', () => {
        expect(new CellConverter().convert('int', 'oops').ok).toBe(false);
    });
});
