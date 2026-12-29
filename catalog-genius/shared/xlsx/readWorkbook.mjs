import { openZip } from './zip.mjs';
import { child, childrenOf, findAll, parseXml } from './xml.mjs';

export const MAX_FILE_BYTES = 40 * 1024 * 1024;
export const MAX_SHEET_ROWS = 2000;
const EMU_PER_POINT = 12700;
/** A picture belongs to a row when at least this share of its height lies on it. */
const CLEAR_SHARE = 0.6;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) && value !== undefined && value !== '' ? Number(value) : fallback);
const isOn = (value) => value === '1' || value === 'true';

function columnIndex(ref) {
  let index = 0;
  for (const letter of /^[A-Z]*/.exec(ref)[0]) index = index * 26 + letter.charCodeAt(0) - 64;
  return index - 1;
}

function resolvePath(from, target) {
  const parts = target.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

async function readRelations(zip, part) {
  const cut = part.lastIndexOf('/') + 1;
  const xml = await zip.readText(`${part.slice(0, cut)}_rels/${part.slice(cut)}.rels`);
  const relations = new Map();
  for (const rel of findAll(xml ? parseXml(xml) : null, 'Relationship')) {
    const { Id, Type = '', Target = '', TargetMode } = rel.attrs;
    const external = TargetMode === 'External';
    relations.set(Id, { type: Type.split('/').at(-1), target: external ? Target : resolvePath(part, Target), external });
  }
  return relations;
}

const richText = (node) =>
  node.children.map((c) => (c.name === 't' ? c.text : c.name === 'r' ? childrenOf(c, 't').map((t) => t.text).join('') : '')).join('');

/** Excel stores 19.99 as 19.989999999999998 and long codes as 8.901E+12. */
function plainNumber(text) {
  const value = Number(text);
  if (!Number.isFinite(value)) return text;
  const rounded = Number(value.toPrecision(15));
  return Math.abs(rounded) < 1e21 ? String(Number.isInteger(rounded) ? BigInt(rounded) : rounded) : text;
}

function readCell(cell, strings) {
  const { t: type } = cell.attrs;
  if (type === 'inlineStr') return richText(child(cell, 'is') || { children: [] });
  const value = child(cell, 'v')?.text ?? '';
  if (type === 's') return strings[Number(value)] ?? '';
  if (type === 'b') return value === '1' ? 'TRUE' : 'FALSE';
  return !type || type === 'n' ? (value === '' ? '' : plainNumber(value)) : value;
}

/** Pictures placed in a cell ("Place in Cell") hang off the cell's value, not off a drawing. */
async function readCellPictureTargets(zip) {
  const text = await zip.readText('xl/metadata.xml');
  if (!text) return () => null;
  const metadata = parseXml(text);
  const typeNames = childrenOf(child(metadata, 'metadata', 'metadataTypes'), 'metadataType').map((t) => t.attrs.name);
  const richIndexes = childrenOf(child(metadata, 'metadata'), 'futureMetadata')
    .filter((f) => f.attrs.name === 'XLRICHVALUE')
    .flatMap((f) => childrenOf(f, 'bk').map((bk) => num(findAll(bk, 'rvb')[0]?.attrs.i, -1)));
  const valueBlocks = childrenOf(child(metadata, 'metadata', 'valueMetadata'), 'bk').map((bk) => child(bk, 'rc')?.attrs);

  const load = async (name) => {
    const xml = await zip.readText(`xl/richData/${name}`);
    return xml ? parseXml(xml) : null;
  };
  const values = findAll(await load('rdrichvalue.xml'), 'rv');
  const structures = findAll(await load('rdrichvaluestructure.xml'), 's').map((s) => childrenOf(s, 'k').map((k) => k.attrs.n));
  const links = findAll(await load('richValueRel.xml'), 'rel').map((r) => r.attrs.id);
  const relations = await readRelations(zip, 'xl/richData/richValueRel.xml');

  return (vm) => {
    const block = valueBlocks[Number(vm) - 1];
    if (!block || typeNames[Number(block.t) - 1] !== 'XLRICHVALUE') return null;
    const rich = values[richIndexes[Number(block.v)]];
    if (!rich) return null;
    const at = structures[num(rich.attrs.s)]?.indexOf('_rvRel:LocalImageIdentifier') ?? -1;
    if (at < 0) return null;
    return relations.get(links[Number(childrenOf(rich, 'v')[at]?.text)]) || { missing: true };
  };
}

/** WPS Office keeps its in-cell pictures in a part of its own, named by a DISPIMG formula. */
async function readWpsPictureTargets(zip) {
  const xml = await zip.readText('xl/cellimages.xml');
  const byId = new Map();
  if (!xml) return byId;
  const relations = await readRelations(zip, 'xl/cellimages.xml');
  for (const pic of findAll(parseXml(xml), 'pic')) {
    byId.set(findAll(pic, 'cNvPr')[0]?.attrs.name, relations.get(findAll(pic, 'blip')[0]?.attrs.embed) || { missing: true });
  }
  return byId;
}

/** Shares a picture's height out over the rows it lies on. */
function coverage(anchor, heightOf) {
  const from = child(anchor, 'from');
  if (!from) return null;
  const at = (node, name) => num(child(node, name)?.text);
  const firstRow = at(from, 'row') + 1;
  const start = at(from, 'rowOff');
  const to = child(anchor, 'to');
  const shares = new Map();
  if (to) {
    const lastRow = Math.min(at(to, 'row') + 1, firstRow + MAX_SHEET_ROWS);
    for (let row = firstRow; row <= lastRow; row += 1) {
      const top = row === firstRow ? start : 0;
      const bottom = row === lastRow ? Math.min(at(to, 'rowOff'), heightOf(row)) : heightOf(row);
      if (bottom > top) shares.set(row, bottom - top);
    }
  } else {
    let left = num(child(anchor, 'ext')?.attrs.cy);
    for (let row = firstRow, top = start; left > 0 && row < firstRow + MAX_SHEET_ROWS; row += 1, top = 0) {
      const part = Math.min(left, Math.max(0, heightOf(row) - top));
      if (part > 0) shares.set(row, part);
      left -= part;
    }
  }
  if (shares.size === 0) shares.set(firstRow, 1); // A picture in a hidden row has no height.
  return { row: firstRow, column: at(from, 'col'), shares };
}

/** Decides which product row a floating picture belongs to. Never picks between two likely rows. */
function rowForPicture({ row, column, shares }, { ownerOf, merges, headerRow }) {
  const merge = merges.find((m) => m.top < m.bottom && row >= m.top && row <= m.bottom && column >= m.left && column <= m.right);
  const byOwner = new Map();
  const rows = merge ? Array.from({ length: merge.bottom - merge.top + 1 }, (_, i) => [merge.top + i, 1]) : [...shares];
  for (const [r, share] of rows) {
    const owner = ownerOf(r);
    if (owner) byOwner.set(owner, (byOwner.get(owner) || 0) + share);
  }
  const ranked = [...byOwner].sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0) {
    return { row: null, candidates: [], reason: row <= headerRow ? 'It is above the product rows.' : `Row ${row} has no product.` };
  }
  const total = ranked.reduce((sum, [, share]) => sum + share, 0);
  if (ranked.length === 1 || (!merge && ranked[0][1] / total >= CLEAR_SHARE)) return { row: ranked[0][0], candidates: [], reason: null };
  const candidates = ranked.filter(([, share]) => share / total >= 0.1).map(([r]) => r).sort((a, b) => a - b);
  return { row: null, candidates, reason: `It lies over rows ${candidates.join(', ')}.` };
}

async function readSheet(zip, { name, path }, { strings, cellPicture, wpsPictures }) {
  const sheet = child(parseXml(await zip.readText(path)), 'worksheet');
  const warnings = [];
  const merges = findAll(child(sheet, 'mergeCells'), 'mergeCell').flatMap(({ attrs }) => {
    const match = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(attrs.ref || '');
    return match ? [{ left: columnIndex(match[1]), top: Number(match[2]), right: columnIndex(match[3]), bottom: Number(match[4]) }] : [];
  });
  const defaultHeight = num(child(sheet, 'sheetFormatPr')?.attrs.defaultRowHeight, 15);
  const geometry = new Map();
  const byNumber = new Map();
  const cellPictures = [];
  let lastNumber = 0;
  for (const rowNode of childrenOf(child(sheet, 'sheetData'), 'row')) {
    const number = num(rowNode.attrs.r, lastNumber + 1);
    lastNumber = number;
    const hidden = isOn(rowNode.attrs.hidden);
    geometry.set(number, hidden ? 0 : num(rowNode.attrs.ht, defaultHeight));
    const cells = [];
    for (const cell of childrenOf(rowNode, 'c')) {
      const column = cell.attrs.r ? columnIndex(cell.attrs.r) : cells.length;
      const where = cell.attrs.r || `row ${number}`;
      const formula = child(cell, 'f')?.text || '';
      const wpsId = /DISPIMG\(\s*"([^"]+)"/i.exec(formula)?.[1];
      const picture = cell.attrs.vm ? cellPicture(cell.attrs.vm) : wpsId ? wpsPictures.get(wpsId) || { missing: true } : null;
      if (picture) {
        cellPictures.push({ row: number, picture, where });
        continue;
      }
      let value = readCell(cell, strings).trim();
      if (cell.attrs.t === 'e') {
        warnings.push(`Cell ${where} on "${name}" shows the error ${value}, so it was read as empty.`);
        value = '';
      } else if (formula && !child(cell, 'v')) {
        warnings.push(`Cell ${where} on "${name}" has a formula without a saved result. Open the file in Excel, save it and import it again.`);
      }
      if (value) cells[column] = value;
    }
    if (cells.length === 0) continue;
    byNumber.set(number, { number, hidden, cells });
    if (byNumber.size > MAX_SHEET_ROWS + 1) throw new Error(`"${name}" has more than ${MAX_SHEET_ROWS} rows. Split the file into smaller ones.`);
  }

  // A value in cells merged downwards counts for every product row that the merge covers.
  const filled = new Set();
  for (const { top, bottom, left } of merges) {
    const value = byNumber.get(top)?.cells[left];
    if (!value) continue;
    for (let r = top + 1; r <= bottom && r - top <= MAX_SHEET_ROWS; r += 1) {
      const row = byNumber.get(r);
      if (row && !row.cells[left]) {
        row.cells[left] = value;
        filled.add(r);
      }
    }
  }
  if (filled.size) warnings.push(`Merged cells on "${name}": their value was repeated in rows ${[...filled].sort((a, b) => a - b).join(', ')}.`);

  const rows = [...byNumber.values()].sort((a, b) => a.number - b.number);
  const headerRow = rows[0]?.number ?? 0;
  const ownerOf = (r) => {
    if (r > headerRow && byNumber.has(r)) return r;
    const over = merges.find((m) => m.top < r && r <= m.bottom && m.top > headerRow && byNumber.has(m.top));
    return over ? over.top : null;
  };
  const heightOf = (r) => (geometry.get(r) ?? defaultHeight) * EMU_PER_POINT;

  const pictures = [];
  const add = async (relation, place) => {
    const file = relation?.target?.split('/').at(-1) || 'picture';
    const mimeType = MIME[file.split('.').at(-1).toLowerCase()];
    let problem = null;
    let data = null;
    if (!relation || relation.missing) problem = 'Its file is missing from the workbook.';
    else if (relation.external) problem = 'It is only a link to a file outside the workbook.';
    else if (!mimeType) problem = `Its format (${file.split('.').at(-1).toUpperCase()}) cannot be used. Save it as PNG or JPEG.`;
    else {
      data = await zip.read(relation.target);
      if (!data?.length) problem = 'Its file is missing or empty.';
    }
    pictures.push({ name: file, label: '', mimeType: mimeType || null, data: problem ? null : data, problem, ...place });
  };

  for (const { row, picture, where } of cellPictures) {
    const owner = ownerOf(row);
    await add(picture, {
      row: owner, anchorRow: row, cell: where, candidates: [], reason: owner ? null : `Row ${row} has no product.`,
    });
  }
  const relations = await readRelations(zip, path);
  for (const { target, type } of relations.values()) {
    if (type !== 'drawing') continue;
    const xml = await zip.readText(target);
    if (!xml) continue;
    const links = await readRelations(zip, target);
    let charts = 0;
    for (const anchor of child(parseXml(xml), 'wsDr')?.children ?? []) {
      charts += findAll(anchor, 'graphicFrame').length;
      const cover = coverage(anchor, heightOf);
      for (const pic of findAll(anchor, 'pic')) {
        const blip = findAll(pic, 'blip')[0]?.attrs || {};
        const place = cover
          ? { ...rowForPicture(cover, { ownerOf, merges, headerRow }), anchorRow: cover.row }
          : { row: null, anchorRow: null, candidates: [], reason: 'It is not attached to a cell.' };
        await add(links.get(blip.embed || blip.link), { ...place, cell: null, label: findAll(pic, 'cNvPr')[0]?.attrs.name || '' });
      }
    }
    if (charts) warnings.push(`"${name}" has ${charts} chart${charts === 1 ? '' : 's'}, which ${charts === 1 ? 'was' : 'were'} not imported.`);
  }
  const hiddenRows = rows.slice(1).filter((r) => r.hidden).map((r) => r.number);
  if (hiddenRows.length) warnings.push(`Hidden rows on "${name}" were included: ${hiddenRows.join(', ')}. Remove them below if you don't want them.`);
  return { name, rows, pictures, warnings };
}

/** Reads the visible sheets of an .xlsx file with the pictures on them. */
export async function readWorkbook(bytes) {
  if (bytes.length > MAX_FILE_BYTES) throw new Error(`The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB. Split it into smaller files.`);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    throw new Error('This is an old .xls file or a password-protected one. Save it in Excel as .xlsx without a password.');
  }
  const zip = openZip(bytes);
  const rootRelations = [...(await readRelations(zip, '')).values()];
  const workbookPath = rootRelations.find((r) => r.type === 'officeDocument')?.target || 'xl/workbook.xml';
  const workbookXml = await zip.readText(workbookPath);
  if (!workbookXml) throw new Error('This is not a valid .xlsx file, or it is damaged.');
  const relations = await readRelations(zip, workbookPath);
  const listed = findAll(parseXml(workbookXml), 'sheet').map(({ attrs }) => ({
    name: attrs.name || 'Sheet', hidden: Boolean(attrs.state && attrs.state !== 'visible'), relation: relations.get(attrs.id),
  }));
  const usable = listed.filter((s) => s.relation?.type === 'worksheet' && zip.has(s.relation.target));
  const visible = usable.filter((s) => !s.hidden);
  if (visible.length === 0) throw new Error('This file has no visible sheet.');

  const stringsPath = [...relations.values()].find((r) => r.type === 'sharedStrings')?.target;
  const stringsXml = stringsPath && (await zip.readText(stringsPath));
  const context = {
    strings: stringsXml ? childrenOf(child(parseXml(stringsXml), 'sst'), 'si').map(richText) : [],
    cellPicture: await readCellPictureTargets(zip),
    wpsPictures: await readWpsPictureTargets(zip),
  };
  const sheets = [];
  for (const { name, relation } of visible) sheets.push(await readSheet(zip, { name, path: relation.target }, context));
  return { sheets, hiddenSheets: usable.filter((s) => s.hidden).map((s) => s.name) };
}
