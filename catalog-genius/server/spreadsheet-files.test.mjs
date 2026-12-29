import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { describe, it } from 'node:test';
import { parseSpreadsheet, rowsFromSheet, sortPictures } from '../shared/spreadsheet.mjs';
import { writeWorkbook } from '../shared/xlsx/writeWorkbook.mjs';
import { buildZip, openZip } from '../shared/xlsx/zip.mjs';
import { picture } from './testing/outsideWorld.mjs';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const png = (seed) => picture(seed, { width: 40, height: 40, format: 'png' });
const rels = (list) => `<Relationships>${list.map(([id, type, target, mode]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${mode ? ` TargetMode="${mode}"` : ''}/>`).join('')}</Relationships>`;
const text = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
const at = (row, offset = 0) => `<xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row - 1}</xdr:row><xdr:rowOff>${offset}</xdr:rowOff>`;
const anchor = (from, to, embed) =>
  `<xdr:twoCellAnchor><xdr:from>${from}</xdr:from><xdr:to>${to}</xdr:to><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Pic"/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="${embed}"/></xdr:blipFill></xdr:pic></xdr:twoCellAnchor>`;

/** A workbook with one sheet, built part by part so a test can put anything in it. */
async function workbook({ sheet, after = '', drawing, drawingRels, files = [], names = ['Goods'] }) {
  return buildZip([
    { name: '_rels/.rels', data: rels([['a', 'officeDocument', 'xl/workbook.xml']]) },
    { name: 'xl/workbook.xml', data: `<workbook xmlns:r="${REL}"><sheets><sheet name="${names[0]}" sheetId="1" r:id="s"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: rels([['s', 'worksheet', 'worksheets/data.xml']]) },
    { name: 'xl/worksheets/data.xml', data: `<worksheet><sheetData>${sheet}</sheetData>${after}</worksheet>` },
    ...(drawing
      ? [
          { name: 'xl/worksheets/_rels/data.xml.rels', data: rels([['d', 'drawing', '../drawings/d.xml']]) },
          { name: 'xl/drawings/d.xml', data: `<xdr:wsDr>${drawing}</xdr:wsDr>` },
          { name: 'xl/drawings/_rels/d.xml.rels', data: rels(drawingRels) },
        ]
      : []),
    ...files,
  ]);
}
const row = (n, ...cells) => `<row r="${n}">${cells.map((c, i) => text(`${'BCDEF'[i]}${n}`, c)).join('')}</row>`;
const header = row(1, 'Product Name', 'Price');
const read = async (bytes) => (await parseSpreadsheet(bytes, 'goods.xlsx')).sheets[0];

describe('Excel files', () => {
  it('reads a streamed file with a hidden first sheet, several sheets, hidden rows and merged cells', async () => {
    const bytes = new Uint8Array(await fs.readFile(new URL('./testing/fixtures/streamed-reordered-sheets.xlsx', import.meta.url)));
    assert.equal(new DataView(bytes.buffer).getUint32(18, true), 0, 'the sizes are missing from the local headers');
    const file = await parseSpreadsheet(bytes, 'goods.xlsx');
    assert.deepEqual(file.sheets.map((s) => s.name), ['Products', 'More & more']);
    assert.match(file.warnings[0], /Hidden sheets were not read: Hidden/);

    const [products, more] = file.sheets;
    const rows = rowsFromSheet(products);
    assert.equal(rows.length, 5);
    assert.deepEqual(rows.map((r) => [r.vendor, r.sku, r.price, r.stock, r.rowNumber, r.sheet])[0], ['Loom', 'S-1', '19.99', '0', 2, 'Products']);
    const { matched } = sortPictures(products);
    assert.deepEqual(matched.map((p) => p.row), [2, 3, 4, 5, 6]);
    assert.equal(new Set(matched.map((p) => Buffer.from(p.data).toString('base64'))).size, 5, 'each row has its own picture');
    assert.deepEqual(more.rows, [['Z', '5', '', ''].slice(0, more.headers.length), ['Y', '5', '', ''].slice(0, more.headers.length)]);
    assert.match(more.warnings.join(' '), /Merged cells.*rows 3.*Hidden rows.*3/);
  });

  it('puts pictures on rows by their position and asks when two rows are equally likely', async () => {
    const half = 95_250;
    const sheet = await read(
      await workbook({
        sheet: header + row(2, 'Mug') + row(3, 'Vase') + row(5, 'Bowl'),
        after: '<drawing r:id="d"/>',
        drawing: [
          anchor(at(3), at(3, half), 'r1'), // Order in the file is not the order of the rows.
          anchor(at(2), at(2, half), 'r2'),
          anchor(at(3, half), at(3, half * 1.5), 'r3'), // A second one on row 3.
          anchor(at(2, half), at(3, half), 'r4'), // Half on row 2, half on row 3.
          anchor(at(4), at(4, half), 'r5'), // A blank row.
          anchor(at(5), at(5, half), 'r6'), // A format that browsers cannot show.
          anchor(at(5), at(5, half), 'r7'), // A picture whose file is gone.
          anchor(at(5), at(5, half), 'r8'),
        ].join(''),
        drawingRels: [
          ['r1', 'image', '../media/a.png'], ['r2', 'image', '../media/b.png'], ['r3', 'image', '../media/c.png'], ['r4', 'image', '../media/d.png'],
          ['r5', 'image', '../media/e.png'], ['r6', 'image', '../media/f.emf'], ['r7', 'image', '../media/gone.png'],
          ['r8', 'image', 'https://example.com/x.png', 'External'],
        ],
        files: await Promise.all(['a.png', 'b.png', 'c.png', 'd.png', 'e.png', 'f.emf'].map(async (n, i) => ({ name: `xl/media/${n}`, data: await png(i) }))),
      })
    );
    const { matched, undecided, unreadable } = sortPictures(sheet);
    assert.deepEqual(matched.map((p) => [p.name, p.row]), [['a.png', 3], ['b.png', 2], ['c.png', 3]]);
    assert.deepEqual(undecided.map((p) => [p.name, p.candidates]), [['d.png', [2, 3]], ['e.png', []]]);
    assert.match(undecided[1].reason, /e\.png on "Goods", row 4\. Row 4 has no product/);
    assert.equal(unreadable.length, 3);
    for (const [i, reason] of [/f\.emf on "Goods", row 5.*EMF/, /gone\.png on "Goods", row 5.*missing/, /x\.png.*outside the workbook/].entries()) assert.match(unreadable[i], reason);
  });

  it('reads pictures that Excel placed inside a cell', async () => {
    const sheet = await read(
      await workbook({
        sheet: `${header}<row r="2"><c r="A2" t="e" vm="1"><v>#VALUE!</v></c>${text('B2', 'Mug')}</row>${row(3, 'Vase')}`,
        files: [
          { name: 'xl/metadata.xml', data: '<metadata><metadataTypes count="1"><metadataType name="XLRICHVALUE"/></metadataTypes><futureMetadata name="XLRICHVALUE"><bk><extLst><ext><xlrd:rvb i="0"/></ext></extLst></bk></futureMetadata><valueMetadata><bk><rc t="1" v="0"/></bk></valueMetadata></metadata>' },
          { name: 'xl/richData/rdrichvalue.xml', data: '<rvData><rv s="0"><v>0</v><v>5</v></rv></rvData>' },
          { name: 'xl/richData/rdrichvaluestructure.xml', data: '<rvStructures><s t="_localImage"><k n="_rvRel:LocalImageIdentifier" t="i"/><k n="CalcOrigin" t="i"/></s></rvStructures>' },
          { name: 'xl/richData/richValueRel.xml', data: '<richValueRels><rel r:id="rId1"/></richValueRels>' },
          { name: 'xl/richData/_rels/richValueRel.xml.rels', data: rels([['rId1', 'image', '../media/in-cell.png']]) },
          { name: 'xl/media/in-cell.png', data: await png(9) },
        ],
      })
    );
    assert.deepEqual(sortPictures(sheet).matched.map((p) => [p.name, p.row, p.cell]), [['in-cell.png', 2, 'A2']]);
    assert.deepEqual(sheet.warnings, []);
  });

  it('refuses files that are too large, damaged, protected or empty, and says why', async () => {
    const bomb = await buildZip([{ name: 'big.xml', data: 'a'.repeat(3_000_000) }]);
    await assert.rejects(openZip(bomb, { maxUnpackedBytes: 1_000_000 }).read('big.xml'), /unpacks to more data/);
    const many = Array.from({ length: 2002 }, (_, i) => row(i + 2, `P${i}`)).join('');
    await assert.rejects(read(await workbook({ sheet: header + many })), /more than 2000 rows/);
    await assert.rejects(read(new Uint8Array(500)), /not a valid \.xlsx/);
    await assert.rejects(read(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, ...new Array(600).fill(0)])), /old \.xls file or a password-protected/);
    await assert.rejects(read(await workbook({ sheet: header })), /at least one product row/);
  });

  it('writes files that keep text codes, a 0, symbols and several pictures per row', async () => {
    const data = await png(3);
    const bytes = await writeWorkbook({
      sheetName: 'A & B', headers: ['Photo', 'Product Name', 'SKU', 'Stock'],
      rows: [[null, 'Tee <"1">\nnew', '007', 0], [null, 'Mug', '1e5', null]],
      pictures: [{ row: 0, data, mimeType: 'image/png' }, { row: 0, data: await png(4), mimeType: 'image/png' }, { row: 1, data, mimeType: 'image/png' }],
    });
    const sheet = await read(bytes);
    assert.deepEqual(sheet.rows, [['', 'Tee <"1">\nnew', '007', '0'], ['', 'Mug', '1e5', '']]);
    assert.deepEqual(sortPictures(sheet).matched.map((p) => p.row), [2, 2, 3]);
    await assert.rejects(writeWorkbook({ sheetName: 'x', headers: ['Name'], rows: [['a'.repeat(40_000)]] }), /longer than Excel allows/);
  });
});
