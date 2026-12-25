/**
 * Server-side document text extraction (PDF, DOCX, TXT, MD, LinkedIn PDF exports)
 * plus SSRF-safe optional JD URL fetching (Bonus B5).
 */
import mammoth from 'mammoth';
import { APP_CONFIG } from '../core/config';
import { OrchestratorError } from '../core/orchestrator';
import net from 'node:net';
import dns from 'node:dns/promises';

export async function extractTextFromBuffer(params: {
  buffer: Buffer;
  fileName: string;
}): Promise<{ text: string; fileType: string; pageCount: number }> {
  const { buffer, fileName } = params;
  if (buffer.byteLength > APP_CONFIG.maxFileSizeBytes) {
    throw new OrchestratorError(
      413,
      'FILE_TOO_LARGE',
      `Uploaded file exceeds the ${(APP_CONFIG.maxFileSizeBytes / (1024 * 1024)).toFixed(0)} MB limit.`
    );
  }

  const lower = (fileName || '').toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : '';

  if (!(APP_CONFIG.allowedExtensions as readonly string[]).includes(ext)) {
    throw new OrchestratorError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      `Unsupported file extension "${ext || 'unknown'}". Allowed formats: PDF, DOCX, TXT, MD.`
    );
  }

  if (ext === '.txt' || ext === '.md') {
    const text = buffer.toString('utf-8').trim();
    return {
      text,
      fileType: ext.slice(1),
      pageCount: Math.max(1, Math.ceil(text.split(/\n/).length / 46)),
    };
  }

  if (ext === '.docx') {
    try {
      const result = await mammoth.extractRawText({ buffer });
      const text = (result.value || '').trim();
      return {
        text,
        fileType: 'docx',
        pageCount: Math.max(1, Math.ceil(text.split(/\n/).length / 46)),
      };
    } catch {
      throw new OrchestratorError(
        400,
        'CORRUPT_DOCX',
        'Could not extract text from the DOCX file. Please ensure it is a valid, unencrypted Word document.'
      );
    }
  }

  if (ext === '.pdf') {
    try {
      // Dynamically import legacy Node-compatible pdfjs build
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const uint8 = new Uint8Array(buffer);
      const loadingTask = pdfjs.getDocument({
        data: uint8,
        useSystemFonts: true,
      });
      const pdf = await loadingTask.promise;
      const pages: string[] = [];

      for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
        const page = await pdf.getPage(pageNum);
        const content = await page.getTextContent();
        // Sort items roughly top-to-bottom, left-to-right to stabilize two-column & LinkedIn exports
        const items: Array<{ str: string; transform: number[] }> = [];
        for (const rawItem of content.items) {
          if (typeof rawItem === 'object' && rawItem !== null && 'str' in rawItem && 'transform' in rawItem) {
            const candidate = rawItem as { str: string; transform: number[] };
            items.push(candidate);
          }
        }
        items.sort((a, b) => {
          const yDiff = Math.abs(b.transform[5] - a.transform[5]);
          if (yDiff > 4) return b.transform[5] - a.transform[5];
          return a.transform[4] - b.transform[4];
        });

        let lastY = -1;
        let lineBuf: string[] = [];
        const pageLines: string[] = [];
        for (const item of items) {
          const y = Math.round(item.transform[5]);
          if (lastY !== -1 && Math.abs(lastY - y) > 4) {
            pageLines.push(lineBuf.join(' ').trim());
            lineBuf = [];
          }
          if (item.str.trim()) lineBuf.push(item.str);
          lastY = y;
        }
        if (lineBuf.length > 0) pageLines.push(lineBuf.join(' ').trim());
        pages.push(pageLines.join('\n'));
      }

      const fullText = pages.join('\n\n').trim();
      return {
        text: fullText,
        fileType: 'pdf',
        pageCount: pdf.numPages,
      };
    } catch {
      throw new OrchestratorError(
        400,
        'CORRUPT_PDF',
        'Could not parse this PDF. If it is password-protected or corrupted, please upload a readable PDF, DOCX, TXT, or MD file.'
      );
    }
  }

  throw new OrchestratorError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported file format.');
}

function isPrivateOrLocalIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    return norm === '::1' || norm.startsWith('fc') || norm.startsWith('fd') || norm.startsWith('fe80');
  }
  return true;
}

/**
 * Safely fetches plain text from a public HTTP/HTTPS job posting URL (blocks SSRF targets).
 */
export async function fetchJobPostingUrl(rawUrl: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new OrchestratorError(400, 'INVALID_URL', 'Please provide a valid HTTP or HTTPS job posting URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new OrchestratorError(400, 'INVALID_URL_SCHEME', 'Only http:// and https:// URLs are allowed.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new OrchestratorError(400, 'BLOCKED_URL_HOST', 'Private or local network URLs are not permitted.');
  }

  try {
    const resolved = await dns.lookup(hostname, { all: true });
    for (const entry of resolved) {
      if (isPrivateOrLocalIp(entry.address)) {
        throw new OrchestratorError(400, 'BLOCKED_PRIVATE_IP', 'URL resolves to a restricted network address.');
      }
    }
  } catch (err) {
    if (err instanceof OrchestratorError) throw err;
    throw new OrchestratorError(400, 'DNS_LOOKUP_FAILED', 'Could not resolve the job posting URL host.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(parsed.toString(), {
      signal: controller.signal,
      headers: { 'User-Agent': 'TruthCV-Fetcher/2.0' },
    });
    if (!response.ok) {
      throw new OrchestratorError(
        400,
        'URL_FETCH_FAILED',
        `Remote page returned HTTP ${response.status}. Try pasting the job description text instead.`
      );
    }
    const html = await response.text();
    // Strip script/style blocks and tags safely into plain text
    const stripped = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, '\n')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (stripped.length < APP_CONFIG.minJdChars) {
      throw new OrchestratorError(
        400,
        'EMPTY_URL_CONTENT',
        'Could not extract enough job description text from that URL. Please paste it directly.'
      );
    }
    return stripped.slice(0, APP_CONFIG.maxJdChars);
  } catch (err) {
    if (err instanceof OrchestratorError) throw err;
    throw new OrchestratorError(
      503,
      'URL_FETCH_TIMEOUT',
      'Timed out fetching the job posting URL. Please paste the job description text directly.'
    );
  } finally {
    clearTimeout(timeout);
  }
}
