import { readStatementBytes } from '@shared/spreadsheet';

export const readStatementFile = async (file: File): Promise<(string | number)[][]> => readStatementBytes(new Uint8Array(await file.arrayBuffer()), file.name);
