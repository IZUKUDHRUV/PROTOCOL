/** Just enough ZIP for .xlsx files. Works in browsers and in Node, without dependencies. */
const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END64_LOCATOR = 0x07064b50;
const END64 = 0x06064b50;
const TOO_BIG_FOR_32 = 0xffffffff;
const decoder = new TextDecoder();
const encoder = new TextEncoder();

async function pump(bytes, transform, maxBytes) {
  const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error('This file unpacks to more data than can be imported. Split it into smaller files.');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

const damaged = () => new Error('This is not a valid .xlsx file, or it is damaged.');

function findEnd(view) {
  // The end record is followed only by a comment of up to 65535 bytes.
  for (let at = view.byteLength - 22; at >= Math.max(0, view.byteLength - 22 - 65535); at -= 1) {
    if (view.getUint32(at, true) === END) return at;
  }
  throw damaged();
}

/**
 * Lists a ZIP file from its central directory. Files written as a stream have no sizes
 * in their local headers, so those headers are only used to find where the data starts.
 */
export function openZip(bytes, { maxUnpackedBytes = 150 * 1024 * 1024, maxEntries = 5000 } = {}) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 22) throw damaged();
  try {
    const end = findEnd(view);
    let count = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    if (end >= 20 && view.getUint32(end - 20, true) === END64_LOCATOR) {
      const end64 = Number(view.getBigUint64(end - 12, true));
      if (view.getUint32(end64, true) !== END64) throw damaged();
      count = Number(view.getBigUint64(end64 + 32, true));
      at = Number(view.getBigUint64(end64 + 48, true));
    }
    if (count > maxEntries) throw new Error('This file has too many parts to be imported.');

    const entries = new Map();
    for (let i = 0; i < count; i += 1) {
      if (view.getUint32(at, true) !== CENTRAL) throw damaged();
      const nameLength = view.getUint16(at + 28, true);
      const extraLength = view.getUint16(at + 30, true);
      const entry = {
        encrypted: Boolean(view.getUint16(at + 8, true) & 1),
        method: view.getUint16(at + 10, true),
        packed: view.getUint32(at + 20, true),
        size: view.getUint32(at + 24, true),
        offset: view.getUint32(at + 42, true),
      };
      const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
      // Large sizes, and some streaming writers, keep the real values in a ZIP64 field.
      for (let x = at + 46 + nameLength, stop = x + extraLength; x + 4 <= stop; x += 4 + view.getUint16(x + 2, true)) {
        if (view.getUint16(x, true) !== 1) continue;
        let field = x + 4;
        for (const key of ['size', 'packed', 'offset']) {
          if (entry[key] !== TOO_BIG_FOR_32) continue;
          entry[key] = Number(view.getBigUint64(field, true));
          field += 8;
        }
      }
      entries.set(name.replace(/^\//, ''), entry);
      at += 46 + nameLength + extraLength + view.getUint16(at + 32, true);
    }

    let budget = maxUnpackedBytes;
    const read = async (name) => {
      const entry = entries.get(name);
      if (!entry) return null;
      if (entry.encrypted) throw new Error('This file is password protected. Remove the password and try again.');
      if (view.getUint32(entry.offset, true) !== LOCAL) throw damaged();
      const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
      const packed = bytes.subarray(start, start + entry.packed);
      if (packed.length !== entry.packed || ![0, 8].includes(entry.method)) throw damaged();
      const data = entry.method === 8
        ? await pump(packed, new DecompressionStream('deflate-raw'), budget)
        : packed;
      budget -= data.length;
      if (budget < 0) throw new Error('This file unpacks to more data than can be imported. Split it into smaller files.');
      return data;
    };
    return {
      names: [...entries.keys()],
      has: (name) => entries.has(name),
      read,
      readText: async (name) => {
        const data = await read(name);
        return data && decoder.decode(data);
      },
    };
  } catch (err) {
    throw err instanceof RangeError ? damaged() : err;
  }
}

let crcTable;
function crc32(bytes) {
  crcTable ||= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function header(signature, fields) {
  const size = 4 + fields.reduce((sum, [width]) => sum + width, 0);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  view.setUint32(0, signature, true);
  let at = 4;
  for (const [width, value] of fields) {
    if (width === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += width;
  }
  return out;
}

/** @param {Array<{name: string, data: string | Uint8Array}>} files Pictures are stored as they are; text is compressed. */
export async function buildZip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  const DOS_DATE = 0x21; // 1 January 1980: the same input always gives the same file.
  for (const file of files) {
    const name = encoder.encode(file.name);
    const isText = typeof file.data === 'string';
    const raw = isText ? encoder.encode(file.data) : file.data;
    const packed = isText ? await pump(raw, new CompressionStream('deflate-raw'), Infinity) : raw;
    const common = [
      [2, 0x0800], [2, isText ? 8 : 0], [2, 0], [2, DOS_DATE], [4, crc32(raw)], [4, packed.length], [4, raw.length],
      [2, name.length], [2, 0],
    ];
    const local = header(LOCAL, [[2, 20], ...common]);
    parts.push(local, name, packed);
    directory.push(header(CENTRAL, [[2, 20], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), name);
    offset += local.length + name.length + packed.length;
  }
  const directorySize = directory.reduce((sum, part) => sum + part.length, 0);
  const all = [
    ...parts, ...directory,
    header(END, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, directorySize], [4, offset], [2, 0]]),
  ];
  const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
