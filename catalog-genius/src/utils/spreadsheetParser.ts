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
  | 'stock'
  | 'variants'
  | 'imageUrl'
  | 'instructions';

export interface ParsedSpreadsheet {
  fileName: string;
  format: 'csv' | 'xlsx';
  headers: string[];
  rows: string[][];
  /** Line of each row in the file, counting the header as line 1. */
  rowNumbers: number[];
  suggestedMapping: Record<number, CatalogColumnField>;
}

/** The first rule that fits wins, so specific headers come before the general name rule. */
const HEADER_RULES: Array<{ field: CatalogColumnField; pattern: RegExp }> = [
  // Known columns that look like another field, for example in a Shopify export.
  { field: 'ignore', pattern: /\b(seo|meta|alt|compare|supplier|customer|tracker|policy|status|minimum|reorder)\b/i },
  { field: 'sku', pattern: /\bsku\b|stock\s*keeping|item\s*code/i },
  { field: 'imageUrl', pattern: /image|photo|picture/i },
  { field: 'brand', pattern: /\b(brand|vendor|manufacturer)\b/i },
  { field: 'category', pattern: /categor(y|ies)|product\s*type|^type$/i },
  { field: 'price', pattern: /\bprice\b|\bmrp\b|^cost$/i },
  { field: 'stock', pattern: /\b(stock|inventory|qty|quantity)\b/i },
  { field: 'colour', pattern: /^colou?r(\s*name)?$/i },
  { field: 'material', pattern: /^(material|fabric)(\s*name)?$/i },
  { field: 'variants', pattern: /^(variants?|options?|size)(\s*name)?$/i },
  { field: 'description', pattern: /description|^(body|details|notes)\b/i },
  { field: 'specs', pattern: /^(spec(ification)?s?|attributes|features)$/i },
  { field: 'instructions', pattern: /^(instructions?|prompt)$/i },
  { field: 'name', pattern: /\b(name|title)\b|^product$/i },
];

export function suggestColumnMapping(headers: string[]): Record<number, CatalogColumnField> {
  return Object.fromEntries(
    headers.map((header, idx) => {
      const clean = header.replace(/_+/g, ' ').trim();
      return [idx, HEADER_RULES.find((rule) => rule.pattern.test(clean))?.field ?? 'ignore'];
    })
  );
}

export function parseCsvText(csvText: string, fileName = 'upload.csv'): ParsedSpreadsheet {
  const lines = csvText
    .split(/\r?\n/)
    .map((text, i) => ({ text: text.trim(), number: i + 1 }))
    .filter((line) => Boolean(line.text));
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

  const headers = parseLine(lines[0].text);
  const rows = lines.slice(1).map((line) => parseLine(line.text));
  return {
    fileName,
    format: 'csv',
    headers,
    rows,
    rowNumbers: lines.slice(1).map((line) => line.number),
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
  const lineNumbers: number[] = [];
  sheetDoc.querySelectorAll('row').forEach((rowEl, position) => {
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
      lineNumbers.push(Number(rowEl.getAttribute('r')) || position + 1);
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
    rowNumbers: lineNumbers.slice(1),
    suggestedMapping: suggestColumnMapping(headers),
  };
}
