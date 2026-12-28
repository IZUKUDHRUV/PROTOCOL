export type CatalogColumnField =
  | 'ignore'
  | 'name'
  | 'brand'
  | 'category'
  | 'description'
  | 'specs'
  | 'colour'
  | 'material'
  | 'sku'
  | 'price'
  | 'variants'
  | 'imageUrl'
  | 'instructions';

export interface ParsedSpreadsheet {
  fileName: string;
  format: 'csv' | 'xlsx';
  headers: string[];
  rows: string[][];
  suggestedMapping: Record<number, CatalogColumnField>;
}

const HEADER_MATCHERS: Array<{ field: CatalogColumnField; pattern: RegExp }> = [
  { field: 'name', pattern: /^(product\s*)?(name|title)$/i },
  { field: 'brand', pattern: /^(brand|vendor|manufacturer)$/i },
  { field: 'category', pattern: /^(category|product\s*type|type)$/i },
  { field: 'description', pattern: /^(description|body|details|notes)$/i },
  { field: 'specs', pattern: /^(spec(ification)?s?|attributes|features)$/i },
  { field: 'colour', pattern: /^(colou?r)$/i },
  { field: 'material', pattern: /^(material|fabric)$/i },
  { field: 'sku', pattern: /^(sku|variant\s*sku|item\s*code)$/i },
  { field: 'price', pattern: /^(price|variant\s*price|mrp|cost)$/i },
  { field: 'variants', pattern: /^(variants?|options?|size)$/i },
  { field: 'imageUrl', pattern: /^(image(\s*src|\s*url)?|reference\s*image(\s*url)?)$/i },
  { field: 'instructions', pattern: /^(instructions?|prompt|notes)$/i },
];

export function suggestColumnMapping(headers: string[]): Record<number, CatalogColumnField> {
  const mapping: Record<number, CatalogColumnField> = {};
  headers.forEach((h, idx) => {
    const clean = h.trim();
    const matched = HEADER_MATCHERS.find((m) => m.pattern.test(clean));
    if (matched) {
      mapping[idx] = matched.field;
    } else if (/name|title/i.test(clean)) {
      mapping[idx] = 'name';
    } else if (/price/i.test(clean)) {
      mapping[idx] = 'price';
    } else if (/image|photo/i.test(clean)) {
      mapping[idx] = 'imageUrl';
    } else {
      mapping[idx] = 'ignore';
    }
  });
  return mapping;
}

export function parseCsvText(csvText: string, fileName = 'upload.csv'): ParsedSpreadsheet {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error('Spreadsheet must include a header row and at least one data row.');
  }

  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = parseLine(lines[0]);
  const rows = lines.slice(1).map(parseLine);
  return {
    fileName,
    format: 'csv',
    headers,
    rows,
    suggestedMapping: suggestColumnMapping(headers),
  };
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser DecompressionStream is unavailable for .xlsx parsing.');
  }
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const stream = new Blob([copy.buffer]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

async function extractZipEntries(buffer: ArrayBuffer): Promise<Record<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const entries: Record<string, string> = {};
  const decoder = new TextDecoder('utf-8');

  let offset = 0;
  while (offset + 30 < bytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;

    const method = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);

    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const fileName = decoder.decode(bytes.slice(nameStart, nameStart + nameLen));
    const slice = bytes.slice(dataStart, dataStart + compSize);

    if (fileName.endsWith('.xml')) {
      const plain = method === 8 ? await inflateRawBytes(slice) : slice;
      entries[fileName] = decoder.decode(plain);
    }

    offset = dataStart + compSize;
  }
  return entries;
}

function colLettersToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

export async function parseXlsxFile(file: File): Promise<ParsedSpreadsheet> {
  const buffer = await file.arrayBuffer();
  const entries = await extractZipEntries(buffer);
  const sheetXml = entries['xl/worksheets/sheet1.xml'];
  if (!sheetXml) {
    throw new Error('Could not read worksheet data (xl/worksheets/sheet1.xml) from .xlsx file.');
  }

  const sharedStrings: string[] = [];
  if (entries['xl/sharedStrings.xml']) {
    const doc = new DOMParser().parseFromString(entries['xl/sharedStrings.xml'], 'application/xml');
    doc.querySelectorAll('si').forEach((si) => {
      sharedStrings.push(si.textContent || '');
    });
  }

  const sheetDoc = new DOMParser().parseFromString(sheetXml, 'application/xml');
  const parsedRows: string[][] = [];
  sheetDoc.querySelectorAll('row').forEach((rowEl) => {
    const rowArr: string[] = [];
    rowEl.querySelectorAll('c').forEach((cell) => {
      const ref = cell.getAttribute('r') || '';
      const colMatch = /^([A-Z]+)/.exec(ref);
      const colIdx = colMatch ? colLettersToIndex(colMatch[1]) : rowArr.length;
      const type = cell.getAttribute('t');
      const vText = cell.querySelector('v')?.textContent || cell.querySelector('is t')?.textContent || '';
      const value =
        type === 's' ? sharedStrings[Number(vText)] ?? '' : vText;
      rowArr[colIdx] = value.trim();
    });
    if (rowArr.some((cell) => Boolean(cell))) {
      parsedRows.push(rowArr);
    }
  });

  if (parsedRows.length < 2) {
    throw new Error('Excel sheet must include a header row and at least one product row.');
  }

  const headers = parsedRows[0].map((h, i) => h || `Column ${i + 1}`);
  const rows = parsedRows.slice(1).map((r) => headers.map((_, i) => r[i] || ''));
  return {
    fileName: file.name,
    format: 'xlsx',
    headers,
    rows,
    suggestedMapping: suggestColumnMapping(headers),
  };
}
