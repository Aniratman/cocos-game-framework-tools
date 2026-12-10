import { describe, expect, it } from 'vitest';

import { CellConverter } from '../../src/config/validate/CellConverter';

describe('Cell converter', () => {
    it('uses consistent empty values for scalar, boolean, array and object fields', () => {
        const converter = new CellConverter();

        expect(converter.convert('string', '')).toEqual({ ok: true, value: '' });
        expect(converter.convert('bool', '')).toEqual({ ok: true, value: false });
        expect(converter.convert('number[]', '')).toEqual({ ok: true, value: [] });
        expect(converter.convert('object', '')).toEqual({ ok: true, value: {} });
    });

    it('parses structured JSON objects and rejects invalid object values', () => {
        const converter = new CellConverter();

        expect(converter.convert('object', '{"health":10,"tags":["fire"]}')).toEqual({
            ok: true,
            value: {
                health: 10,
                tags: ['fire'],
            },
        });
        expect(converter.convert('object', '[1,2]').ok).toBe(false);
        expect(converter.convert('object', '{invalid}').ok).toBe(false);
    });

    it('rejects empty required numbers instead of silently converting to zero', () => {
        const converter = new CellConverter();

        expect(converter.convert('number', '').ok).toBe(false);
    });

    it('accepts decimal numbers and rejects the legacy int type', () => {
        const converter = new CellConverter();

        expect(converter.convert('number', '1.5')).toEqual({ ok: true, value: 1.5 });
        expect(converter.convert('int', '1').ok).toBe(false);
    });

    it('splits arrays with comma, semicolon or pipe separators', () => {
        const converter = new CellConverter();

        expect(converter.convert('string[]', 'fire, ice; poison|physical')).toEqual({
            ok: true,
            value: ['fire', 'ice', 'poison', 'physical'],
        });
        expect(converter.convert('ref:arpg.enemy.Enemy[]', 'enemy.slime;enemy.bat')).toEqual({
            ok: true,
            value: ['enemy.slime', 'enemy.bat'],
        });
    });

    it('rejects objects and nested arrays in primitive arrays', () => {
        const converter = new CellConverter();

        expect(converter.convert('number[]', '[[1]]').ok).toBe(false);
        expect(converter.convert('bool[]', '[[true]]').ok).toBe(false);
        expect(converter.convert('string[]', '[{"name":"fire"}]').ok).toBe(false);
    });

    it('converts direct enum types through schema enum definitions', () => {
        const converter = new CellConverter({
            SkillShape: {
                name: 'SkillShape',
                comment: 'Skill hit shape',
                members: [
                    { key: 'Self', value: 'self', comment: 'Self' },
                    { key: 'Arc', value: 'arc', comment: 'Arc' },
                ],
            },
        });

        expect(converter.convert('enum:SkillShape', 'self')).toEqual({
            ok: true,
            value: 'self',
        });
        expect(converter.convert('enum:SkillShape[]', 'Self;Arc')).toEqual({
            ok: true,
            value: ['self', 'arc'],
        });
        expect(converter.convert('enum:SkillShape', 'invalid').ok).toBe(false);
    });
});
