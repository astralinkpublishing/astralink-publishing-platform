import {isIP} from 'node:net';
import {inflateRawSync} from 'node:zlib';
import {BackendHttpError} from '../foundation/auth.mjs';

export const MAX_UPLOAD_BYTES = 20_000_000;
export const MAX_COVER_REFERENCE_BYTES = 5_000_000;

const types = Object.freeze({
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  txt: 'text/plain',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
});
const formats = Object.freeze({
  manuscript: ['docx','doc','pdf','txt'],
  profile_photo: ['jpg','jpeg','png','webp','avif'],
  cover_reference: ['jpg','jpeg','png','webp','avif','pdf'],
  cover_reference_image: ['jpg','jpeg','png','webp','avif'],
  supporting_document: ['docx','doc','pdf','txt','jpg','jpeg','png','webp','avif'],
  design: ['pdf','jpg','jpeg','png','webp','avif'],
  cover_sample: ['jpg','jpeg','png','webp','avif','pdf'],
  book_draft: ['pdf','docx','doc'],
  isbn_allotment: ['pdf','jpg','jpeg','png','webp','avif'],
  proof: ['pdf','jpg','jpeg','png','webp','avif'],
  production: ['pdf'],
  publishing_invoice: ['pdf'],
});

function invalidFile() {
  throw new BackendHttpError(415, 'INVALID_FILE', 'The file contents do not match a supported format.');
}

export function fileDeclaration({name, size, category}) {
  if (typeof name !== 'string' || name.length > 180 || /[\\/\x00-\x1f\x7f]/u.test(name) ||
      name === '.' || name === '..' || !name.trim()) invalidFile();
  const format = name.split('.').at(-1).toLowerCase();
  if (typeof category !== 'string' || !Object.hasOwn(formats, category) ||
      !formats[category].includes(format) || !name.includes('.')) invalidFile();
  const isAuthorCoverRefImage =
    category === 'cover_reference_image' ||
    (category === 'cover_reference' && ['jpg', 'jpeg', 'png', 'webp', 'avif'].includes(format));
  const maxBytes = isAuthorCoverRefImage ? MAX_COVER_REFERENCE_BYTES : MAX_UPLOAD_BYTES;
  if (!Number.isSafeInteger(size) || size < 1 || size > maxBytes) {
    throw new BackendHttpError(
      413,
      'INVALID_FILE_SIZE',
      isAuthorCoverRefImage
        ? 'Reference images must be 5 MB (5,000,000 bytes) or smaller.'
        : 'The file must be between 1 and 20,000,000 bytes (20 MB).',
    );
  }
  return {name, size, category, format, mime: types[format]};
}

export function externalHttpsLink(value) {
  if (typeof value === 'string' && value.length <= 2048 && !/[\s\\]/u.test(value)) {
    try {
      const url = new URL(value);
      const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
      if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
          hostname.includes('.') && !isIP(hostname) &&
          !/\.(localhost|local|internal|test|invalid|example)$/.test(hostname)) return url.href;
    } catch {
      // Malformed URL.
    }
  }
  throw new BackendHttpError(400, 'INVALID_EXTERNAL_LINK', 'Enter a valid external HTTPS sharing link.');
}

function validDocx(bytes) {
  // Read the central directory only. Inspect the two required Word parts with bounded inflation.
  const footer = bytes.lastIndexOf(Buffer.from('504b0506', 'hex'));
  if (footer < 0 || footer + 22 > bytes.length || bytes.readUInt32LE(footer + 4) !== 0 ||
      footer + 22 + bytes.readUInt16LE(footer + 20) !== bytes.length) return false;
  const count = bytes.readUInt16LE(footer + 10);
  let position = bytes.readUInt32LE(footer + 16);
  if (count > 4096 || count !== bytes.readUInt16LE(footer + 8) ||
      position + bytes.readUInt32LE(footer + 12) !== footer) return false;
  const required = new Map([
    ['[Content_Types].xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'],
    ['word/document.xml', 'wordprocessingml/2006/main'],
  ]);
  const seen = new Set();
  for (let i = 0; i < count; i++) {
    if (position + 46 > footer || bytes.readUInt32LE(position) !== 0x02014b50) return false;
    const nameLength = bytes.readUInt16LE(position + 28);
    const next = position + 46 + nameLength + bytes.readUInt16LE(position + 30) + bytes.readUInt16LE(position + 32);
    if (!nameLength || next > footer) return false;
    const name = bytes.toString('utf8', position + 46, position + 46 + nameLength);
    if (seen.has(name) || /(^\/|\\|(?:^|\/)\.\.(?:\/|$)|vbaProject|\/embeddings\/|\/activeX\/)/i.test(name) ||
        bytes.readUInt16LE(position + 8) & 1) return false;
    seen.add(name);
    if (required.has(name)) {
      const offset = bytes.readUInt32LE(position + 42);
      const size = bytes.readUInt32LE(position + 20);
      const method = bytes.readUInt16LE(position + 10);
      if (offset + 30 > position || bytes.readUInt32LE(offset) !== 0x04034b50 ||
          bytes.readUInt16LE(offset + 8) !== method || ![0, 8].includes(method)) return false;
      const start = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28);
      if (start + size > position || bytes.readUInt32LE(position + 24) > 16_000_000 ||
          bytes.toString('utf8', offset + 30, offset + 30 + bytes.readUInt16LE(offset + 26)) !== name) return false;
      const compressed = bytes.subarray(start, start + size);
      const part = method === 8 ? inflateRawSync(compressed, {maxOutputLength:16_000_000}) : compressed;
      if (part.length !== bytes.readUInt32LE(position + 24) || !part.includes(required.get(name)) ||
          /<!DOCTYPE|<!ENTITY/i.test(part.toString('utf8'))) return false;
      required.delete(name);
    }
    position = next;
  }
  return required.size === 0 && position === footer;
}

export function validateFileBytes(file, bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length !== file.size || bytes.length > MAX_UPLOAD_BYTES) invalidFile();
  const ascii = (start, end) => bytes.subarray(start, end).toString('ascii');
  const validators = {
    pdf: () => /^%PDF-[12]\.\d/.test(ascii(0, 8)) && /%%EOF\s*$/.test(ascii(-1030)),
    docx: () => validDocx(bytes),
    doc: () => bytes.length >= 512 && bytes.subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex')),
    txt: () => !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(new TextDecoder('utf-8', {fatal:true}).decode(bytes)),
    jpg: () => bytes.length > 10 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff &&
      bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9,
    png: () => bytes.length > 45 && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
      bytes.readUInt32BE(8) === 13 && ascii(12, 16) === 'IHDR' && ascii(-8, -4) === 'IEND',
    webp: () => bytes.length > 20 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP' &&
      bytes.readUInt32LE(4) + 8 === bytes.length && ['VP8 ', 'VP8L', 'VP8X'].includes(ascii(12, 16)),
    avif: () => {
      if (bytes.length < 16 || ascii(4, 8) !== 'ftyp') return false;
      const boxSize = bytes.readUInt32BE(0);
      if (boxSize < 16 || boxSize > bytes.length || boxSize > 1024) return false;
      const majorBrand = ascii(8, 12);
      if (majorBrand === 'avif' || majorBrand === 'avis') return true;
      for (let off = 16; off + 4 <= boxSize; off += 4) {
        const brand = ascii(off, off + 4);
        if (brand === 'avif' || brand === 'avis') return true;
      }
      return false;
    },
  };
  let valid = false;
  try {
    valid = (file.format === 'jpeg' ? validators.jpg : validators[file.format])();
  } catch {
    // Invalid compression, encoding or container structure.
  }
  if (!valid) invalidFile();
  return types[file.format];
}
