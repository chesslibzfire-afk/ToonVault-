// Minimal "store only" ZIP writer and reader. Videos are already compressed, so nothing is
// compressed here; the point is one file that holds the backup data AND the video clips.
const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

// Reads the blob in 4 MB slices so a big video never has to sit in memory all at once.
async function crc32OfBlob(blob) {
  let crc = 0xffffffff;
  const CH = 4 * 1024 * 1024;
  for (let off = 0; off < blob.size; off += CH) {
    const buf = new Uint8Array(await blob.slice(off, off + CH).arrayBuffer());
    for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

// entries: [{ name, blob }]  ->  Blob (application/zip)
export async function buildZip(entries, onProgress = () => {}) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  const { time, date } = dosDateTime(new Date());
  for (let i = 0; i < entries.length; i++) {
    const { name, blob } = entries[i];
    onProgress(i, entries.length, name);
    const nameBytes = enc.encode(name);
    const size = blob.size;
    if (size >= 0xffffffff || offset >= 0xffffffff) throw new Error("This backup is bigger than a single zip allows (4 GB).");
    const crc = await crc32OfBlob(blob);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, SIG_LOCAL, true);
    lh.setUint16(4, 20, true);
    lh.setUint16(6, 0x0800, true); // UTF-8 names
    lh.setUint16(8, 0, true); // stored
    lh.setUint16(10, time, true);
    lh.setUint16(12, date, true);
    lh.setUint32(14, crc, true);
    lh.setUint32(18, size, true);
    lh.setUint32(22, size, true);
    lh.setUint16(26, nameBytes.length, true);
    lh.setUint16(28, 0, true);
    parts.push(lh.buffer, nameBytes, blob);
    central.push({ nameBytes, crc, size, offset });
    offset += 30 + nameBytes.length + size;
  }
  const cdStart = offset;
  let cdSize = 0;
  for (const c of central) {
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, SIG_CENTRAL, true);
    ch.setUint16(4, 20, true);
    ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, 0, true);
    ch.setUint16(12, time, true);
    ch.setUint16(14, date, true);
    ch.setUint32(16, c.crc, true);
    ch.setUint32(20, c.size, true);
    ch.setUint32(24, c.size, true);
    ch.setUint16(28, c.nameBytes.length, true);
    ch.setUint32(42, c.offset, true);
    parts.push(ch.buffer, c.nameBytes);
    cdSize += 46 + c.nameBytes.length;
  }
  const eo = new DataView(new ArrayBuffer(22));
  eo.setUint32(0, SIG_EOCD, true);
  eo.setUint16(8, central.length, true);
  eo.setUint16(10, central.length, true);
  eo.setUint32(12, cdSize, true);
  eo.setUint32(16, cdStart, true);
  parts.push(eo.buffer);
  return new Blob(parts, { type: "application/zip" });
}

export async function looksLikeZip(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    return head[0] === 0x50 && head[1] === 0x4b; // "PK"
  } catch (e) {
    return false;
  }
}

// Reads a zip made by buildZip (stored entries). Returns { names(), has(name), blob(name, type) }.
export async function readZip(file) {
  const size = file.size;
  const tailLen = Math.min(size, 22 + 65535);
  const tail = new DataView(await file.slice(size - tailLen, size).arrayBuffer());
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("That isn't a zip file.");
  const count = tail.getUint16(eocd + 10, true);
  const cdSize = tail.getUint32(eocd + 12, true);
  const cdOff = tail.getUint32(eocd + 16, true);
  const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const entries = new Map();
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > cd.byteLength || cd.getUint32(p, true) !== SIG_CENTRAL) throw new Error("The zip's file list is damaged.");
    const method = cd.getUint16(p + 10, true);
    const csize = cd.getUint32(p + 20, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    const lho = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    entries.set(name, { method, csize, lho });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    names: () => [...entries.keys()],
    has: (name) => entries.has(name),
    async blob(name, type = "") {
      const e = entries.get(name);
      if (!e) throw new Error(`"${name}" is missing from the zip.`);
      if (e.method !== 0) throw new Error("This zip uses compression ToonVault can't read.");
      const lh = new DataView(await file.slice(e.lho, e.lho + 30).arrayBuffer());
      if (lh.getUint32(0, true) !== SIG_LOCAL) throw new Error("The zip is damaged.");
      const start = e.lho + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
      return file.slice(start, start + e.csize, type);
    },
  };
}
