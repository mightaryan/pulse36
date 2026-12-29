import zlib from 'node:zlib';
import mammoth from 'mammoth';

export { analyzeResumeText, scoreJobAgainstResume } from './resumeMatcher.ts';

/**
 * Lazy-loads pdf-parse's PDF.js core inside PDF parsing so module startup never fails in serverless ESM/CJS.
 */
async function extractPdfTextWithPdfJs(buffer: Buffer): Promise<string> {
  const mod = await import('pdf-parse/lib/pdf.js/v1.10.100/build/pdf.js');
  const pdfjs = mod.default ?? (mod as unknown as typeof mod.default);
  pdfjs.disableWorker = true;
  const doc = await pdfjs.getDocument(buffer);
  try {
    let fullText = '';
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
      const page = await doc.getPage(pageNum);
      const textContent = await page.getTextContent({
        normalizeWhitespace: false,
        disableCombineTextItems: false,
      });
      let lastY: number | undefined;
      let pageText = '';
      for (const item of textContent.items) {
        const y = Array.isArray(item.transform) ? item.transform[5] : undefined;
        const chunk = item.str || '';
        if (lastY === undefined || y === lastY) {
          pageText += chunk;
        } else {
          pageText += `\n${chunk}`;
        }
        lastY = y;
      }
      fullText += `\n\n${pageText}`;
    }
    return fullText.trim();
  } finally {
    doc.destroy();
  }
}

function decodePdfLiteralString(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_m, oct) => String.fromCharCode(parseInt(oct, 8)));
}

function decodeHexPdfString(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length < 2) return '';
  const buf = Buffer.from(clean.length % 2 === 0 ? clean : `${clean}0`, 'hex');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < buf.length; i += 2) {
      out += String.fromCharCode((buf[i] << 8) | buf[i + 1]);
    }
    return out;
  }
  return buf.toString('latin1');
}

function extractTextFromPdfStreamText(content: string): string[] {
  const chunks: string[] = [];
  // Extract Tj literal strings: (...) Tj
  const tjMatches = content.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|'|")/g);
  for (const m of tjMatches) {
    const val = decodePdfLiteralString(m[1]).trim();
    if (val) chunks.push(val);
  }

  // Extract TJ array strings: [ (...) -12 (...) ] TJ
  const tjArrays = content.matchAll(/\[((?:[^[\]]|\[[^\]]*\])*)\]\s*TJ/g);
  for (const arr of tjArrays) {
    let line = '';
    for (const part of arr[1].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)|<([0-9a-fA-F]+)>/g)) {
      if (part[1] !== undefined) line += decodePdfLiteralString(part[1]);
      else if (part[2] !== undefined) line += decodeHexPdfString(part[2]);
    }
    if (line.trim()) chunks.push(line.trim());
  }

  // Standalone parenthesized strings inside BT ... ET blocks
  const btBlocks = content.matchAll(/BT[\s\S]{1,16000}?ET/g);
  for (const blk of btBlocks) {
    for (const m of blk[0].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)) {
      const val = decodePdfLiteralString(m[1]).trim();
      if (val && val.length >= 2) chunks.push(val);
    }
  }
  return chunks;
}

/**
 * Fallback PDF text extraction when legacy pdf-parse throws on compressed XRefs or unusual generators.
 */
function extractPdfTextFallback(buffer: Buffer): string {
  const latin = buffer.toString('latin1');
  const collected: string[] = [...extractTextFromPdfStreamText(latin)];

  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(latin)) !== null) {
    const rawBytes = Buffer.from(match[1], 'latin1');
    const candidates: Buffer[] = [rawBytes];
    try {
      candidates.push(zlib.inflateSync(rawBytes));
    } catch {
      try {
        candidates.push(zlib.inflateRawSync(rawBytes));
      } catch {
        // Non-deflate or image stream
      }
    }

    for (const buf of candidates) {
      const text = buf.toString('latin1');
      if (text.includes('BT') || text.includes('Tj') || text.includes('TJ')) {
        collected.push(...extractTextFromPdfStreamText(text));
      }
    }
  }

  return collected
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractReadableBinaryStrings(buffer: Buffer): string {
  const asciiMatches = buffer.toString('latin1').match(/[A-Za-z0-9][A-Za-z0-9+#.,:/@&()\- ]{4,}/g) || [];
  const utf16Matches = buffer.toString('utf16le').match(/[A-Za-z0-9][A-Za-z0-9+#.,:/@&()\- ]{4,}/g) || [];
  const combined = [...asciiMatches, ...utf16Matches]
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => !/^(?:Microsoft|Word\.Document|Root Entry|SummaryInformation|Content_Types)/i.test(s));
  return Array.from(new Set(combined)).join(' ');
}

function stripRtf(text: string): string {
  return text
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\'[0-9a-f]{2}/gi, ' ')
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function extractResumeText(
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<string> {
  if (!buffer || buffer.length === 0) return '';
  const lower = (fileName || '').toLowerCase();
  const magicAscii = buffer.subarray(0, 8).toString('ascii');
  const isPdf = lower.endsWith('.pdf') || mimeType === 'application/pdf' || magicAscii.startsWith('%PDF-');
  const isZipDocx =
    lower.endsWith('.docx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04);
  const isLegacyDoc =
    lower.endsWith('.doc') ||
    mimeType === 'application/msword' ||
    (buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0);

  if (isPdf) {
    try {
      const text = await extractPdfTextWithPdfJs(buffer);
      if (text && text.trim().length >= 25) {
        return text;
      }
    } catch {
      // Fall through to resilient stream extractor below
    }
    const fallback = extractPdfTextFallback(buffer);
    if (fallback.length >= 25) return fallback;
    return '';
  }

  if (isZipDocx) {
    try {
      const parsed = await mammoth.extractRawText({ buffer });
      if (parsed.value && parsed.value.trim().length >= 25) {
        return parsed.value;
      }
    } catch {
      // Fall through to readable text extraction
    }
    return extractReadableBinaryStrings(buffer);
  }

  if (isLegacyDoc) {
    return extractReadableBinaryStrings(buffer);
  }

  const utf8 = buffer.toString('utf8');
  if (lower.endsWith('.rtf') || magicAscii.startsWith('{\\rtf')) {
    return stripRtf(utf8);
  }
  return utf8;
}
