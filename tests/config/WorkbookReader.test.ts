import { afterEach, describe, expect, it } from 'vitest';

import { WorkbookReader } from '../../src/config/excel/WorkbookReader';
import { createWorkbookFixture, removeWorkbookFixture } from '../support/WorkbookFixture';

const directories: string[] = [];

afterEach(async () => {
    await Promise.all(directories.splice(0).map(removeWorkbookFixture));
});

describe('Excel 读取', () => {
    it('读取前三行定义和后续数据', async () => {
        const fixture = await createWorkbookFixture({
            Skill: [
                ['id', 'damageRatio'],
                ['string', 'number'],
                ['技能 ID', '伤害倍率'],
                ['slash', 1.2],
            ],
        });
        directories.push(fixture.directory);

        const sheets = await new WorkbookReader().read(fixture.path);

        expect(sheets[0]?.rows).toEqual([{ id: 'slash', damageRatio: 1.2 }]);
    });
});
