import { resolvePriceCents } from './price.mjs';
import { readWorkbook, MAX_FILE_BYTES, MAX_SHEET_ROWS } from './xlsx/readWorkbook.mjs';

/** Reads .csv and .xlsx files into queue rows. The screen, the tests and any API use the same code. */

/** The first rule that fits wins, so specific headers come before the general name rule. */
const HEADER_RULES = [
  { field: 'productId', pattern: /^product\s*id$/i },
  { field: 'title', pattern: /^listing title$/i },
  { field: 'seoTitle', pattern: /^(seo|meta)\s*title$/i },
  { field: 'seoDescription', pattern: /^(seo|meta)\s*description$/i },
  { field: 'compareAtPrice', pattern: /\bcompare\b.*\bprice\b/i },
  // Before the photo rule: "Image Prompt" is a wish, not a photo link.
  { field: 'instructions', pattern: /^(?:(?:ai|image|photo|additional|special) )?(?:generation )?(?:prompts?|instructions?)$/i },
  { field: 'referenceUrls', pattern: /^(?:product )?(?:reference|source|product)s?(?: page| product)? (?:urls?|links?)$|^references$/i },
  { field: 'model', pattern: /^(?:product )?model(?: (?:name|number|no\.?|code))?$|^mpn$/i },
  // Known columns that look like another field, for example in a Shopify export.
  { field: 'ignore', pattern: /\b(seo|meta|alt|compare|supplier|customer|tracker|policy|status|minimum|reorder|credits?|position)\b/i },
  { field: 'sku', pattern: /\bsku\b|stock\s*keeping|item\s*code/i },
  { field: 'imageUrl', pattern: /image|photo|picture/i },
  { field: 'brand', pattern: /\b(brand|vendor|manufacturer)\b/i },
  { field: 'category', pattern: /categor(y|ies)|product\s*type|^type$/i },
  { field: 'price', pattern: /\bprice\b|\bmrp\b|^cost$/i },
  { field: 'stock', pattern: /\b(stock|inventory|qty|quantity)\b/i },
  { field: 'colour', pattern: /^colou?rs?(\s*name)?$/i },
  { field: 'size', pattern: /^sizes?(\s*name)?$/i },
  { field: 'material', pattern: /^(material|fabric)(\s*name)?$/i },
  { field: 'tags', pattern: /^(tags?|keywords?)$/i },
  { field: 'variants', pattern: /^variants?$/i },
  { field: 'options', pattern: /^(other )?options?$/i },
  { field: 'description', pattern: /description|^(body|details|notes)\b/i },
  { field: 'specs', pattern: /^(spec(ification)?s?|attributes|features)$/i },
  { field: 'name', pattern: /\b(name|title)\b|^product$/i },
];

export function suggestColumnMapping(headers) {
  return Object.fromEntries(
    headers.map((header, idx) => {
      const clean = header.replace(/_+/g, ' ').trim();
      return [idx, HEADER_RULES.find((rule) => rule.pattern.test(clean))?.field ?? 'ignore'];
    })
  );
}

/** Splits CSV text into records. Quoted cells may hold separators, quotes and line breaks. */
function readCsvRecords(text, separator) {
  const records = [];
  let cells = [];
  let cell = '';
  let quoted = false;
  let wasQuoted = false;
  let line = 1;
  let startLine = 1;
  const endCell = () => {
    cells.push(cell.trim());
    cell = '';
    wasQuoted = false;
  };
  const endRecord = () => {
    endCell();
    if (cells.some(Boolean)) records.push({ number: startLine, cells });
    cells = [];
    startLine = line;
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\n' || (ch === '\r' && text[i + 1] !== '\n')) line += 1;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (ch === '"' && !wasQuoted && cell.trim() === '') {
      cell = '';
      quoted = true;
      wasQuoted = true;
    } else if (ch === separator) endCell();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') continue;
      endRecord();
    } else cell += ch;
  }
  if (quoted) throw new Error(`The quote that opens in the row at line ${startLine} is never closed. Correct the file and import it again.`);
  endRecord();
  return records;
}

/** The separator that splits the header line most often. Excel uses semicolons in many countries. */
function findSeparator(text) {
  const header = text.replace(/"(?:[^"]|"")*"/g, '').split(/\r?\n/).find((l) => l.trim()) || '';
  return [',', ';', '\t'].map((s) => [s, header.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
}

function toSheet({ name, records, pictures = [], warnings = [] }) {
  const [first, ...rest] = records;
  const width = Math.max(first.cells.length, ...rest.map((r) => r.cells.length));
  const headers = Array.from({ length: width }, (_, i) => first.cells[i] || `Column ${i + 1}`);
  return {
    name,
    headers,
    rows: rest.map((r) => headers.map((_, i) => r.cells[i] || '')),
    rowNumbers: rest.map((r) => r.number),
    pictures,
    warnings,
    suggestedMapping: suggestColumnMapping(headers),
  };
}

/** Undoes the apostrophe that our CSV export puts before a value a spreadsheet would run as a formula. */
const unguard = (cell) => cell.replace(/^'(?=[=+\-@])/, '');

export function parseCsvText(csvText, fileName = 'upload.csv') {
  const text = csvText.replace(/^\uFEFF/, '');
  const records = readCsvRecords(text, findSeparator(text));
  if (records.length < 2) throw new Error('Spreadsheet must include a header row and at least one data row.');
  if (records.length > MAX_SHEET_ROWS + 1) throw new Error(`This file has more than ${MAX_SHEET_ROWS} rows. Split it into smaller ones.`);
  records.forEach((r) => {
    r.cells = r.cells.map(unguard);
  });
  return { fileName, format: 'csv', sheets: [toSheet({ name: '', records })], hiddenSheets: [], warnings: [] };
}

export async function parseXlsxBytes(bytes, fileName = 'upload.xlsx') {
  const { sheets, hiddenSheets } = await readWorkbook(bytes);
  const warnings = [];
  const usable = [];
  for (const sheet of sheets) {
    if (sheet.rows.length >= 2) {
      usable.push(toSheet({ ...sheet, records: sheet.rows }));
    } else {
      const pictures = sheet.pictures.length ? ` Its ${sheet.pictures.length} picture(s) were not imported.` : '';
      if (sheet.rows.length || pictures) warnings.push(`Sheet "${sheet.name}" has no product rows, so it was left out.${pictures}`);
    }
  }
  if (usable.length === 0) throw new Error('Excel sheet must include a header row and at least one product row.');
  if (hiddenSheets.length) warnings.push(`Hidden sheets were not read: ${hiddenSheets.join(', ')}.`);
  return { fileName, format: 'xlsx', sheets: usable, hiddenSheets, warnings };
}

export async function parseSpreadsheet(bytes, fileName) {
  if (bytes.length > MAX_FILE_BYTES) throw new Error(`The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB. Split it into smaller files.`);
  if (/\.xlsx$/i.test(fileName)) return parseXlsxBytes(bytes, fileName);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'windows-1252').decode(bytes);
  }
  return parseCsvText(text, fileName);
}

/** Fields that hold one value. If several columns are mapped to one, the first filled cell counts. */
const SINGLE_FIELDS = {
  productId: 'Product ID', model: 'Model', name: 'Product Name', title: 'Listing Title', brand: 'Brand / Vendor', category: 'Category', sku: 'SKU',
  price: 'Price', compareAtPrice: 'Compare-at Price', stock: 'Stock', variants: 'Variants', seoTitle: 'SEO Title', seoDescription: 'SEO Description',
};
const JOIN = { imageUrl: '\n', referenceUrls: '\n', tags: ', ', description: '\n' };

export function columnWarnings(headers, mapping) {
  const warnings = Object.entries(SINGLE_FIELDS).flatMap(([field, label]) => {
    const columns = headers.filter((_, i) => mapping[i] === field).map((h) => `"${h}"`);
    if (columns.length < 2) return [];
    return [`${columns.length} columns are set to ${label}: ${columns.join(', ')}. Only the first filled one in each row is used, so set the others to Ignore.`];
  });
  if (!headers.some((_, i) => mapping[i] === 'name')) {
    warnings.unshift('No column is set to Product Name. Every row will be an error until you choose one.');
  }
  return warnings;
}

const EMPTY_ROW = {
  name: '', description: '', category: '', vendor: '', price: '', compareAtPrice: '', stock: '', sku: '', model: '', imageUrl: '', referenceUrls: '', title: '',
  colour: '', size: '', material: '', specs: '', options: '', variants: '', tags: '', seoTitle: '', seoDescription: '', instructions: '',
};
export const newRow = (values = {}) => ({ ...EMPTY_ROW, duplicateAction: 'skip', ...values });

/** Turns every row into a queue item. Rows without a name are kept, so the problem can be shown. */
export function rowsFromSheet(sheet, mapping = sheet.suggestedMapping) {
  return sheet.rows.map((cells, rowIndex) => {
    const record = {};
    cells.forEach((value, column) => {
      const field = mapping[column];
      if (!field || field === 'ignore' || !value) return;
      if (!record[field]) record[field] = value;
      else if (!SINGLE_FIELDS[field]) record[field] += (JOIN[field] || ' · ') + value;
    });
    const { brand = '', ...fields } = record;
    return newRow({ ...fields, vendor: brand, rowNumber: sheet.rowNumbers[rowIndex], ...(sheet.name && { sheet: sheet.name }) });
  });
}

export function rowFromProduct(p) {
  return newRow({
    productId: p.id,
    name: p.generatedTitle || p.productNameInput || '',
    description: p.generatedDescription || p.sellerNotes || '',
    category: p.generatedCategory || '',
    vendor: p.vendor || '',
    price: resolvePriceCents(p) > 0 ? p.askingPrice : '',
    stock: String(p.stockQty ?? ''),
    sku: p.sku || '',
  });
}

/** Says where a picture was, in words the user can check in Excel. */
export const pictureLabel = (picture, sheetName) =>
  `Picture ${picture.name} on "${sheetName}"${picture.cell ? `, cell ${picture.cell}` : picture.anchorRow ? `, row ${picture.anchorRow}` : ''}`;

/** Shares a sheet's pictures out: those with one clear row, those to decide on, and those that cannot be read. */
export function sortPictures(sheet) {
  const matched = [];
  const undecided = [];
  const unreadable = [];
  for (const picture of sheet.pictures) {
    if (picture.problem) unreadable.push(`${pictureLabel(picture, sheet.name)}, was not imported. ${picture.problem}`);
    else if (picture.row && sheet.rowNumbers.includes(picture.row)) matched.push(picture);
    else undecided.push({ ...picture, reason: `${pictureLabel(picture, sheet.name)}. ${picture.reason || 'It has no product row.'}` });
  }
  return { matched, undecided, unreadable };
}

const plain = (value) => String(value ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const EXTRA_VIEW = /(?: (?:\d{1,2}|front|back|rear|side|top|detail|main))+$/;

/**
 * Finds the row that a photo's file name belongs to: the exact SKU first, then the product name.
 * "mug-2.jpg" also fits "Mug", but only when nothing is called "Mug 2". Several fits are never narrowed down by guessing.
 */
export function matchPhoto(fileName, rows) {
  const full = plain(fileName.replace(/\.[^.]+$/, ''));
  if (!full) return { row: null, candidates: [] };
  const short = full.replace(EXTRA_VIEW, '');
  for (const wanted of new Set([full, short])) {
    for (const field of ['sku', 'name']) {
      const hits = rows.flatMap((row, i) => (plain(row[field]) === wanted ? [i] : []));
      if (hits.length === 1) return { row: hits[0], candidates: [] };
      if (hits.length > 1) return { row: null, candidates: hits };
    }
  }
  return { row: null, candidates: [] };
}

export const nameFromFile = (fileName) => fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
