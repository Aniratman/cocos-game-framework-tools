export interface TableNamespace {
    readonly namespace: string;
    readonly sheetName: string;
    readonly tableKey: string;
    readonly sourcePath: string;
    readonly outputPath: string;
}

export function parseTableNamespace(relativePath: string, sheetName: string): TableNamespace {
    const normalized = relativePath.replaceAll('\\', '/');
    const segments = normalized.split('/').filter((segment) => segment.length > 0);

    if (segments.some((segment) => segment === '..' || segment === '.')) {
        throw new Error(`配表路径不能包含目录逃逸：${relativePath}`);
    }

    if (segments.length < 2) {
        throw new Error(`配表必须位于命名空间文件夹中：${relativePath}`);
    }

    const fileName = segments[segments.length - 1];
    if (fileName === undefined || !fileName.toLowerCase().endsWith('.xlsx')) {
        throw new Error(`配表文件必须是 xlsx：${relativePath}`);
    }

    if (!/^[A-Z][A-Za-z0-9]*$/.test(sheetName)) {
        throw new Error(`Sheet 名必须使用大驼峰：${sheetName}`);
    }

    const folderSegments = segments.slice(0, -1);
    const namespace = folderSegments.join('.');
    return {
        namespace,
        sheetName,
        tableKey: `${namespace}.${sheetName}`,
        sourcePath: normalized,
        outputPath: `${folderSegments.join('/')}/${sheetName}.json`,
    };
}
