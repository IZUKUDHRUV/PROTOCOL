import { readWorkbook } from './readWorkbook.mjs';
import { escapeXml } from './xml.mjs';
import { buildZip } from './zip.mjs';

const EXTENSION = { 'image/jpeg': 'jpeg', 'image/png': 'png' };
const PICTURE_POINTS = 72;
const EMU_PER_POINT = 12700;
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const DRAW = 'http://schemas.openxmlformats.org/drawingml/2006';
const MAX_CELL = 32767;

function columnName(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

const relationsXml = (list) =>
  `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${list
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`)
    .join('')}</Relationships>`;

function cellXml(value, ref) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number') return `<c r="${ref}"><v>${value}</v></c>`;
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

/**
 * Writes one sheet with optional pictures. Numbers become numbers and everything else text,
 * so codes keep their leading zeros. The finished file is read back before it is returned.
 * @param {{sheetName: string, headers: string[], rows: Array<Array<string | number | null>>,
 *   pictureColumn?: number, pictures?: Array<{row: number, data: Uint8Array, mimeType: string, name?: string, width?: number, height?: number}>}} input
 *   `row` is the position in `rows`.
 */
export async function writeWorkbook({ sheetName, headers, rows, pictureColumn = 0, pictures = [] }) {
  for (const [r, row] of rows.entries()) {
    const long = row.findIndex((value) => String(value ?? '').length > MAX_CELL);
    if (long >= 0) throw new Error(`"${headers[long]}" in row ${r + 2} is longer than Excel allows (${MAX_CELL} characters).`);
  }
  const withPicture = new Set(pictures.map((p) => p.row));
  const mostPictures = Math.max(0, ...[...withPicture].map((r) => pictures.filter((p) => p.row === r).length));
  const rowXml = [headers, ...rows].map((cells, r) => {
    const height = withPicture.has(r - 1) ? ` ht="${PICTURE_POINTS + 6}" customHeight="1"` : '';
    return `<row r="${r + 1}"${height}>${cells.map((value, c) => cellXml(value, `${columnName(c)}${r + 1}`)).join('')}</row>`;
  });
  const widths = headers.map((h, c) => {
    const width = c === pictureColumn && mostPictures ? mostPictures * 14 + 2 : /description|image url/i.test(h) ? 40 : 18;
    return `<col min="${c + 1}" max="${c + 1}" width="${width}" customWidth="1"/>`;
  });

  const seen = new Map();
  const anchors = pictures.map((picture, i) => {
    const extension = EXTENSION[picture.mimeType];
    if (!extension) throw new Error(`Excel cannot show pictures of the type ${picture.mimeType}.`);
    const position = seen.get(picture.row) || 0;
    seen.set(picture.row, position + 1);
    const ratio = Math.min(1.25, (picture.width || 1) / (picture.height || 1));
    const height = PICTURE_POINTS * EMU_PER_POINT;
    const offset = (2 + position * (PICTURE_POINTS + 24)) * EMU_PER_POINT;
    return `<xdr:oneCellAnchor><xdr:from><xdr:col>${pictureColumn}</xdr:col><xdr:colOff>${offset}</xdr:colOff><xdr:row>${picture.row + 1}</xdr:row><xdr:rowOff>${3 * EMU_PER_POINT}</xdr:rowOff></xdr:from>`
      + `<xdr:ext cx="${Math.round(height * ratio)}" cy="${height}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="${escapeXml(picture.name || `Picture ${i + 1}`)}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>`
      + `<xdr:blipFill><a:blip r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(height * ratio)}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;
  });
  const media = pictures.map((p, i) => ({ name: `xl/media/image${i + 1}.${EXTENSION[p.mimeType]}`, data: p.data }));
  const hasPictures = pictures.length > 0;

  const file = await buildZip([
    {
      name: '[Content_Types].xml',
      data: `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/>`
        + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        + `${hasPictures ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}</Types>`,
    },
    { name: '_rels/.rels', data: relationsXml([['rId1', 'officeDocument', 'xl/workbook.xml']]) },
    {
      name: 'xl/workbook.xml',
      data: `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    { name: 'xl/_rels/workbook.xml.rels', data: relationsXml([['rId1', 'worksheet', 'worksheets/sheet1.xml']]) },
    {
      name: 'xl/worksheets/sheet1.xml',
      data: `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.join('')}</cols><sheetData>${rowXml.join('')}</sheetData>${hasPictures ? '<drawing r:id="rId1"/>' : ''}</worksheet>`,
    },
    ...(hasPictures
      ? [
          { name: 'xl/worksheets/_rels/sheet1.xml.rels', data: relationsXml([['rId1', 'drawing', '../drawings/drawing1.xml']]) },
          {
            name: 'xl/drawings/drawing1.xml',
            data: `${HEAD}<xdr:wsDr xmlns:xdr="${DRAW}/spreadsheetDrawing" xmlns:a="${DRAW}/main" xmlns:r="${REL}">${anchors.join('')}</xdr:wsDr>`,
          },
          {
            name: 'xl/drawings/_rels/drawing1.xml.rels',
            data: relationsXml(media.map((m, i) => [`rId${i + 1}`, 'image', `../media/${m.name.split('/').at(-1)}`])),
          },
          ...media,
        ]
      : []),
  ]);

  const [sheet] = (await readWorkbook(file)).sheets;
  if (sheet.rows.length !== rows.length + 1 || sheet.pictures.filter((p) => p.data && p.row).length !== pictures.length) {
    throw new Error('The Excel file could not be written correctly, so it was not saved. Try the CSV export.');
  }
  return file;
}
