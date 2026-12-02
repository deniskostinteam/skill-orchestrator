import { lookup as dnsLookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';

export const DEFAULT_MAX_RESPONSE_BYTES = 1024 * 1024; // 1 MB

function parseIpv4Octets(ip: string): readonly [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

export function isBlockedIpAddress(rawIp: string, allowLoopback = false): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const zoneIdx = ip.indexOf('%');
  const cleanIp = zoneIdx !== -1 ? ip.slice(0, zoneIdx) : ip;

  if (cleanIp.startsWith('::ffff:')) {
    const rest = cleanIp.slice(7);
    if (rest.includes('.')) {
      return isBlockedIpAddress(rest, allowLoopback);
    }
    const hexParts = rest.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0] || '', 16);
      const lo = parseInt(hexParts[1] || '', 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        const mapped = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isBlockedIpAddress(mapped, allowLoopback);
      }
    }
    return true;
  }

  const family = isIP(cleanIp);
  if (family === 4) {
    const octets = parseIpv4Octets(cleanIp);
    if (!octets) return true;
    const [a, b] = octets;
    if (a === 127) return !allowLoopback;
    if (a === 0) return true;
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (family === 6) {
    if (cleanIp === '::1') return !allowLoopback;
    if (cleanIp === '::' || cleanIp === '0:0:0:0:0:0:0:0') return true;
    if (cleanIp.startsWith('fc') || cleanIp.startsWith('fd')) return true;
    if (
      cleanIp.startsWith('fe8') ||
      cleanIp.startsWith('fe9') ||
      cleanIp.startsWith('fea') ||
      cleanIp.startsWith('feb')
    ) {
      return true;
    }
    if (cleanIp.startsWith('ff')) return true;
    return false;
  }

  return true;
}

export interface SafeHttpOptions {
  readonly method?: 'GET' | 'POST';
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
  readonly allowLoopback?: boolean;
}

export interface SafeHttpResponse {
  readonly status: number;
  readonly statusText: string;
  readonly body: string;
}

export async function safeHttpRequest(
  rawUrl: string,
  options: SafeHttpOptions = {},
): Promise<SafeHttpResponse> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }

  const isHttps = parsed.protocol === 'https:';
  const isHttp = parsed.protocol === 'http:';
  if (!isHttps && !isHttp) {
    throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
  }

  const allowLoopback = Boolean(options.allowLoopback);
  const hostBare = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isIP(hostBare) && isBlockedIpAddress(hostBare, allowLoopback)) {
    throw new Error(`Blocked SSRF target IP address: ${hostBare}`);
  }
  if (!allowLoopback && (hostBare === 'localhost' || hostBare.endsWith('.localhost'))) {
    throw new Error(`Blocked SSRF localhost target: ${hostBare}`);
  }

  const timeoutMs = options.timeoutMs ?? 8000;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const reqFn = isHttps ? httpsRequest : httpRequest;

  const ssrfLookup = (
    hostname: string,
    lookupOpts: unknown,
    cb: (err: NodeJS.ErrnoException | null, address: string | Array<{ address: string; family: number }>, family?: number) => void,
  ): void => {
    const wantsAll =
      typeof lookupOpts === 'object' && lookupOpts !== null && (lookupOpts as { all?: boolean }).all === true;

    dnsLookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err) {
        cb(err, '');
        return;
      }
      if (!addresses || addresses.length === 0) {
        cb(new Error(`DNS returned no addresses for ${hostname}`), '');
        return;
      }
      for (const entry of addresses) {
        if (isBlockedIpAddress(entry.address, allowLoopback)) {
          const blockedErr = new Error(
            `Blocked SSRF resolved IP ${entry.address} for host ${hostname}`,
          ) as NodeJS.ErrnoException;
          blockedErr.code = 'ERR_SSRF_BLOCKED';
          cb(blockedErr, '');
          return;
        }
      }
      if (wantsAll) {
        cb(null, addresses);
      } else {
        const first = addresses[0]!;
        cb(null, first.address, first.family);
      }
    });
  };

  return new Promise<SafeHttpResponse>((resolveReq, rejectReq) => {
    let settled = false;
    const finishErr = (err: Error): void => {
      if (settled) return;
      settled = true;
      rejectReq(err);
    };

    const req = reqFn(
      {
        protocol: parsed.protocol,
        hostname: hostBare,
        port: parsed.port ? Number(parsed.port) : isHttps ? 443 : 80,
        path: `${parsed.pathname}${parsed.search}`,
        method: options.method ?? 'GET',
        headers: options.headers,
        lookup: ssrfLookup as never,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const statusText = res.statusMessage ?? '';
        if (status >= 300 && status < 400) {
          res.resume();
          finishErr(new Error(`Blocked HTTP redirect (${status}) for security`));
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += buf.length;
          if (total > maxBytes) {
            res.destroy();
            finishErr(new Error(`Response exceeded ${maxBytes} bytes limit`));
            return;
          }
          chunks.push(buf);
        });
        res.on('end', () => {
          if (settled) return;
          settled = true;
          resolveReq({
            status,
            statusText,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
        res.on('error', (e) => finishErr(e));
      },
    );

    const timer = setTimeout(() => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    req.on('close', () => clearTimeout(timer));
    req.on('error', (e) => {
      clearTimeout(timer);
      finishErr(e);
    });

    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}
