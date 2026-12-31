const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let value = i;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[i] = value >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosTime(date = new Date()): { time: number; date: number } {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function u16(value: number): Uint8Array {
  return Uint8Array.of(value & 0xff, (value >>> 8) & 0xff);
}

function u32(value: number): Uint8Array {
  return Uint8Array.of(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

type ZipKeys = { k0: number; k1: number; k2: number };

function crcByte(crc: number, byte: number): number {
  return CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
}

function updateKeys(keys: ZipKeys, byte: number): void {
  keys.k0 = crcByte(keys.k0, byte) >>> 0;
  keys.k1 = (Math.imul(keys.k1 + (keys.k0 & 0xff), 134775813) + 1) >>> 0;
  keys.k2 = crcByte(keys.k2, keys.k1 >>> 24) >>> 0;
}

function keyByte(keys: ZipKeys): number {
  const temp = (keys.k2 | 2) & 0xffff;
  return (Math.imul(temp, temp ^ 1) >>> 8) & 0xff;
}

function initKeys(password: string): ZipKeys {
  const keys = { k0: 0x12345678, k1: 0x23456789, k2: 0x34567890 };
  for (const char of password) updateKeys(keys, char.charCodeAt(0) & 0xff);
  return keys;
}

function encryptBytes(data: Uint8Array, password: string, crc: number): Uint8Array {
  const keys = initKeys(password);
  const header = new Uint8Array(12);
  crypto.getRandomValues(header);
  header[11] = (crc >>> 24) & 0xff;
  const out = new Uint8Array(12 + data.length);
  for (let i = 0; i < 12; i += 1) {
    const plain = header[i];
    out[i] = plain ^ keyByte(keys);
    updateKeys(keys, plain);
  }
  for (let i = 0; i < data.length; i += 1) {
    const plain = data[i];
    out[12 + i] = plain ^ keyByte(keys);
    updateKeys(keys, plain);
  }
  return out;
}

export type ZipFile = { name: string; text?: string; bytes?: Uint8Array };

export function createZip(files: ZipFile[], password?: string): Uint8Array {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  const stamp = dosTime();
  const encrypted = Boolean(password);

  for (const file of files) {
    const name = encoder.encode(file.name);
    const raw = file.bytes ?? encoder.encode(file.text ?? "");
    const crc = crc32(raw);
    const payload = encrypted && password ? encryptBytes(raw, password, crc) : raw;
    const flags = encrypted ? 1 : 0;
    const local = concat([
      u32(0x04034b50),
      u16(20),
      u16(flags),
      u16(0),
      u16(stamp.time),
      u16(stamp.date),
      u32(crc),
      u32(payload.length),
      u32(raw.length),
      u16(name.length),
      u16(0),
      name,
      payload,
    ]);
    const central = concat([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(flags),
      u16(0),
      u16(stamp.time),
      u16(stamp.date),
      u32(crc),
      u32(payload.length),
      u32(raw.length),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name,
    ]);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }

  const centralDir = concat(centrals);
  const end = concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(files.length),
    u16(files.length),
    u32(centralDir.length),
    u32(offset),
    u16(0),
  ]);
  return concat([...locals, centralDir, end]);
}

export function downloadBytes(filename: string, bytes: Uint8Array, type = "application/zip"): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
