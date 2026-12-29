export function writeWorkbook(input: {
  sheetName: string;
  headers: string[];
  rows: Array<Array<string | number | null>>;
  pictureColumn?: number;
  pictures?: Array<{ row: number; data: Uint8Array; mimeType: string; name?: string; width?: number; height?: number }>;
}): Promise<Uint8Array>;
