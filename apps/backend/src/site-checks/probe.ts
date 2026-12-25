import { connect } from 'node:tls';

const TIMEOUT_MS = 10_000;

export interface ProbeResult {
  /** Null when the site works. */
  error: string | null;
  responseMs: number;
  /** Null for http:// addresses, and when the certificate could not be read. */
  certExpiresAt: Date | null;
}

const REASONS: Record<string, string> = {
  ENOTFOUND: 'the domain name was not found',
  EAI_AGAIN: 'the domain name could not be looked up',
  ECONNREFUSED: 'the connection was refused',
  ECONNRESET: 'the connection was cut off',
  CERT_HAS_EXPIRED: 'the SSL certificate has expired',
  ERR_TLS_CERT_ALTNAME_INVALID: 'the SSL certificate is for another domain',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'the SSL certificate is self-signed',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'the SSL certificate chain is incomplete',
};

function describeError(err: unknown): string {
  const { name, message, cause } = err as Error & { cause?: NodeJS.ErrnoException };
  if (name === 'TimeoutError') return `no answer within ${TIMEOUT_MS / 1000} seconds`;
  return REASONS[cause?.code ?? ''] ?? cause?.message ?? message;
}

function readCertExpiry(url: URL): Promise<Date | null> {
  if (url.protocol !== 'https:') return Promise.resolve(null);
  return new Promise((resolve) => {
    const socket = connect({
      host: url.hostname,
      port: Number(url.port) || 443,
      servername: url.hostname,
      // Only the date is read here. An invalid certificate already fails the request itself.
      rejectUnauthorized: false,
      timeout: TIMEOUT_MS,
    });
    const finish = (expiry: Date | null) => {
      socket.destroy();
      resolve(expiry);
    };
    socket.on('secureConnect', () => {
      const { valid_to: validTo } = socket.getPeerCertificate();
      finish(validTo ? new Date(validTo) : null);
    });
    socket.on('timeout', () => finish(null));
    socket.on('error', () => finish(null));
  });
}

export async function probe(address: string): Promise<ProbeResult> {
  const startedAt = Date.now();
  const request = fetch(address, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'User-Agent': 'server-monitor' },
  }).then(
    async (res) => {
      const responseMs = Date.now() - startedAt;
      await res.body?.cancel();
      return { error: res.ok ? null : `it answered with error ${res.status}`, responseMs };
    },
    (err) => ({ error: describeError(err), responseMs: Date.now() - startedAt }),
  );
  const [result, certExpiresAt] = await Promise.all([request, readCertExpiry(new URL(address))]);
  return { ...result, certExpiresAt };
}
