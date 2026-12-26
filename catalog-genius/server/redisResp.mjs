import net from 'node:net';
import tls from 'node:tls';

function encodeRespCommand(args) {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    const str = String(arg ?? '');
    const byteLen = Buffer.byteLength(str, 'utf8');
    out += `$${byteLen}\r\n${str}\r\n`;
  }
  return Buffer.from(out, 'utf8');
}

function parseRespReply(buf) {
  if (!buf || buf.length === 0) return { complete: false };
  const prefix = String.fromCharCode(buf[0]);
  const lineEnd = buf.indexOf('\r\n');
  if (lineEnd === -1) return { complete: false };

  if (prefix === '+' || prefix === '-' || prefix === ':') {
    const text = buf.subarray(1, lineEnd).toString('utf8');
    return {
      complete: true,
      isError: prefix === '-',
      value: prefix === ':' ? Number(text) : text,
    };
  }

  if (prefix === '$') {
    const len = Number(buf.subarray(1, lineEnd).toString('utf8'));
    if (len === -1) return { complete: true, isError: false, value: null };
    const start = lineEnd + 2;
    const end = start + len;
    if (buf.length < end + 2) return { complete: false };
    return {
      complete: true,
      isError: false,
      value: buf.subarray(start, end).toString('utf8'),
    };
  }

  return { complete: true, isError: true, value: 'Unsupported RESP reply' };
}

function runSingleResp(socket, args, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    let chunks = [];
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Redis TCP command timed out'));
    }, timeoutMs);

    function onData(chunk) {
      chunks.push(chunk);
      const merged = Buffer.concat(chunks);
      const parsed = parseRespReply(merged);
      if (parsed.complete) {
        cleanup();
        if (parsed.isError) reject(new Error(String(parsed.value || 'Redis error')));
        else resolve(parsed.value);
      }
    }

    function onError(err) {
      cleanup();
      reject(err);
    }

    function cleanup() {
      clearTimeout(timer);
      socket.off('data', onData);
      socket.off('error', onError);
    }

    socket.on('data', onData);
    socket.on('error', onError);
    socket.write(encodeRespCommand(args));
  });
}

export async function runRedisUrlCommand(redisUrl, args) {
  const parsed = new URL(redisUrl);
  const useTls = parsed.protocol === 'rediss:';
  const host = parsed.hostname;
  const port = Number(parsed.port || 6379);
  const password = decodeURIComponent(parsed.password || '');
  const username = decodeURIComponent(parsed.username || '');

  const socket = useTls
    ? tls.connect({ host, port, servername: host })
    : net.connect({ host, port });

  try {
    await new Promise((resolve, reject) => {
      const evt = useTls ? 'secureConnect' : 'connect';
      const t = setTimeout(() => reject(new Error('Redis connect timeout')), 5000);
      socket.once(evt, () => {
        clearTimeout(t);
        resolve();
      });
      socket.once('error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    });

    if (password) {
      await runSingleResp(socket, username ? ['AUTH', username, password] : ['AUTH', password]);
    }
    return await runSingleResp(socket, args);
  } finally {
    if (!socket.destroyed) socket.end();
  }
}
