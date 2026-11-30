import ExcelJS from 'exceljs';

export interface WorkbookSheet {
    readonly name: string;
    readonly fields: readonly string[];
    readonly types: readonly string[];
    readonly comments: readonly string[];
    readonly rows: readonly Readonly<Record<string, unknown>>[];
}

export class WorkbookReader {
    public async read(path: string): Promise<readonly WorkbookSheet[]> {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.readFile(path);
        const sheets: WorkbookSheet[] = [];

        workbook.eachSheet((worksheet) => {
            const columnCount = worksheet.columnCount;
            const fields = readRow(worksheet.getRow(1), columnCount).map(String);
            const types = readRow(worksheet.getRow(2), columnCount).map(String);
            const comments = readRow(worksheet.getRow(3), columnCount).map(String);
            assertFields(fields, worksheet.name);

            const rows: Record<string, unknown>[] = [];
            for (let rowNumber = 4; rowNumber <= worksheet.rowCount; rowNumber += 1) {
                const values = readRow(worksheet.getRow(rowNumber), columnCount);
                if (values.every((value) => value === null || value === '')) {
                    continue;
                }

                const row: Record<string, unknown> = {};
                for (let index = 0; index < fields.length; index += 1) {
                    const field = fields[index];
                    if (field !== undefined) {
                        row[field] = convertCell(values[index], types[index] ?? 'string');
                    }
                }
                rows.push(row);
            }

            sheets.push({
                name: worksheet.name,
                fields,
                types,
                comments,
                rows,
            });
        });

        return sheets;
    }
}

function readRow(row: ExcelJS.Row, columnCount: number): unknown[] {
    const values: unknown[] = [];
    for (let column = 1; column <= columnCount; column += 1) {
        values.push(normalizeCell(row.getCell(column).value));
    }
    return values;
}

function normalizeCell(value: ExcelJS.CellValue): unknown {
    if (value === null || value === undefined) {
        return '';
    }

    if (typeof value === 'object' && 'result' in value) {
        return value.result ?? '';
    }

    if (typeof value === 'object' && 'text' in value) {
        return value.text;
    }

    if (value instanceof Date) {
        return value.toISOString();
    }

    return value;
}

function convertCell(value: unknown, type: string): unknown {
    if (type === 'int' || type === 'number') {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : value;
    }

    if (type === 'bool') {
        if (typeof value === 'boolean') {
            return value;
        }
        return String(value).toUpperCase() === 'TRUE';
    }

    return value;
}

function assertFields(fields: readonly string[], sheetName: string): void {
    if (fields.every((field) => field.length === 0)) {
        throw new Error(`Sheet ${sheetName} 缺少字段行`);
    }

    const unique = new Set(fields);
    if (unique.size !== fields.length) {
        throw new Error(`Sheet ${sheetName} 存在重复字段`);
    }
}
