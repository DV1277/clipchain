const { createHmac, randomBytes } = require('crypto');
const { ipKeyGenerator } = require('express-rate-limit');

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

module.exports = { TRUSTED_PROXIES, createIpHasher };
