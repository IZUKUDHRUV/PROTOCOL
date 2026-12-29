/** A small reader for the plain XML inside .xlsx files. Prefixes such as `xdr:` are dropped. */
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (text) =>
  text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, code) => {
    if (code[0] !== '#') return ENTITIES[code] ?? whole;
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point <= 0x10ffff ? String.fromCodePoint(point) : '';
  });
const local = (name) => name.slice(name.indexOf(':') + 1);

export function parseXml(source) {
  const root = { name: '', attrs: {}, children: [], text: '' };
  const stack = [root];
  const token = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<[?!][^>]*>|<\/[^>]+>|<([^\s/>]+)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>|([^<]+)/g;
  for (const [whole, cdata, tag, attrText, selfClosing, text] of source.matchAll(token)) {
    const parent = stack[stack.length - 1];
    if (text !== undefined) parent.text += decode(text);
    else if (cdata !== undefined) parent.text += cdata;
    else if (tag) {
      const node = { name: local(tag), attrs: {}, children: [], text: '' };
      for (const [, key, double, single] of attrText.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        if (!key.startsWith('xmlns')) node.attrs[local(key)] = decode(double ?? single);
      }
      parent.children.push(node);
      if (!selfClosing) stack.push(node);
    } else if (whole.startsWith('</') && stack.length > 1) stack.pop();
  }
  return root;
}

export const childrenOf = (node, name) => node?.children.filter((c) => c.name === name) ?? [];
export const child = (node, ...path) => path.reduce((at, name) => at?.children.find((c) => c.name === name), node);

/** Every element with this name, at any depth. */
export function findAll(node, name, found = []) {
  for (const c of node?.children ?? []) {
    if (c.name === name) found.push(c);
    findAll(c, name, found);
  }
  return found;
}

export const escapeXml = (value) =>
  String(value ?? '')
    // Characters that XML cannot hold at all.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
    .replace(/\r/g, '&#13;');
