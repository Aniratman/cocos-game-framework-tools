import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import ExcelJS from 'exceljs';

export interface WorkbookFixture {
    readonly [sheetName: string]: readonly (readonly (string | number | boolean)[])[];
}

export async function createWorkbookFixture(fixture: WorkbookFixture): Promise<{
    readonly directory: string;
    readonly path: string;
}> {
    const directory = await mkdtemp(join(tmpdir(), 'framework-config-'));
    const path = join(directory, 'Config.xlsx');
    const workbook = new ExcelJS.Workbook();

    for (const [sheetName, rows] of Object.entries(fixture)) {
        const sheet = workbook.addWorksheet(sheetName);
        for (const row of rows) {
            sheet.addRow([...row]);
        }
    }

    await workbook.xlsx.writeFile(path);
    return { directory, path };
}

export async function removeWorkbookFixture(directory: string): Promise<void> {
    await rm(directory, { recursive: true, force: true });
}
