import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { isIP } from 'net';
import { ipKeyGenerator } from 'express-rate-limit';

// Render puts Cloudflare and its own load balancer in front of the app. Naming
// the trusted networks, instead of counting hops, finds the real client however
// many proxies there are, and a client cannot fake its address by sending its
// own X-Forwarded-For. Source: https://www.cloudflare.com/ips/
const TRUSTED_PROXIES = [
  'loopback', 'linklocal', 'uniquelocal',
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
  '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
  '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32',
  '2a06:98c0::/29', '2c0f:f248::/32',
];

// The browser reaches /api through the website, which forwards it here. Every
// request then arrives from the website's host, so the website's proxy
// (frontend/src/proxy.ts) says who the visitor is in a header of its own.
// X-Forwarded-For cannot carry that: the website's host is not a network that
// can be trusted by address, and a direct caller can write anything there. The
// header counts only with the secret both sides hold, which no browser has.
const PROXY_SECRET_HEADER = 'x-clipchain-proxy-secret';
const CLIENT_IP_HEADER = 'x-clipchain-client-ip';

// Makes req.ip the visitor's address when the website vouches for it. Without
// the secret, or with a wrong one, req.ip stays what the trusted proxies say.
// Both headers are removed, so nothing later can read or log them.
function trustWebsite(secret?: string | null) {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  const expected = secret ? digest(secret) : null;
  return (req, res, next) => {
    const { [PROXY_SECRET_HEADER]: sent, [CLIENT_IP_HEADER]: ip } = req.headers;
    delete req.headers[PROXY_SECRET_HEADER];
    delete req.headers[CLIENT_IP_HEADER];
    // Hashed first, so the comparison takes the same time whatever was sent.
    if (expected && typeof sent === 'string' && timingSafeEqual(digest(sent), expected)
      && typeof ip === 'string' && isIP(ip)) {
      Object.defineProperty(req, 'ip', { value: ip, configurable: true, enumerable: true });
    }
    next();
  };
}

// IPv4 has few enough addresses that an unsalted hash can be reversed by trying
// them all, so the hash is keyed with a random salt kept in the database.
function createIpHasher(db) {
  let saltPromise;
  const loadSalt = async () => {
    await db.query(
      `INSERT INTO app_settings (key, value) VALUES ('ip_salt', $1) ON CONFLICT (key) DO NOTHING`,
      [randomBytes(32).toString('hex')],
    );
    const { rows } = await db.query(`SELECT value FROM app_settings WHERE key = 'ip_salt'`);
    return rows[0].value;
  };
  return async (ip) => {
    saltPromise ||= loadSalt().catch((err) => { saltPromise = undefined; throw err; });
    // ipKeyGenerator groups IPv6 by subnet: one household holds billions of addresses.
    return createHmac('sha256', await saltPromise).update(ipKeyGenerator(ip || 'unknown')).digest('hex');
  };
}

export { TRUSTED_PROXIES, createIpHasher, trustWebsite, PROXY_SECRET_HEADER, CLIENT_IP_HEADER };
