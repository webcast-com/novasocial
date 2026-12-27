import dns from "node:dns/promises";
import net from "node:net";

/**
 * Verify a Googlebot request using forward-confirmed reverse DNS (FCrDNS).
 *
 * The user agent is only a hint. A request is verified only when the immediate
 * client IP has a Googlebot PTR hostname and that hostname resolves back to the
 * same IP. Callers must supply the immediate peer IP, or an IP set by a trusted
 * proxy; they must not trust an arbitrary X-Forwarded-For value.
 *
 * This module deliberately does not exempt Google-InspectionTool, AdsBot, or
 * other Google products. Add those only with their own documented verification
 * rules if the application needs them.
 */

const GOOGLEBOT_USER_AGENT = /(?:^|[\s;(])Googlebot(?:-Image|-Video)?(?:\/|\s|;|$)/i;
// Google's common-crawler PTR masks are crawl-*.googlebot.com and
// geo-crawl-*.geo.googlebot.com. Match complete DNS labels, not a substring.
const GOOGLEBOT_PTR_HOSTNAME = /^(?:crawl|geo-crawl)-[a-z0-9-]+\.(?:googlebot\.com|geo\.googlebot\.com)\.?$/i;

function normalizeIp(value) {
  if (typeof value !== "string") return null;
  const candidate = value.trim().replace(/^\[|\]$/g, "").toLowerCase();
  if (!net.isIP(candidate)) return null;

  // dns.lookup can return an IPv4-mapped IPv6 address on some hosts.
  if (candidate.startsWith("::ffff:")) {
    const mapped = candidate.slice(7);
    if (net.isIPv4(mapped)) return mapped;
  }
  return candidate;
}

async function withTimeout(promise, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("DNS verification timed out")), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function addressesFromLookup(result) {
  if (Array.isArray(result)) return result.map((entry) => entry?.address).filter(Boolean);
  if (typeof result === "string") return [result];
  if (result && typeof result.address === "string") return [result.address];
  return [];
}

/**
 * @param {object} options
 * @param {string} options.userAgent
 * @param {string} options.ip immediate peer IP (not an arbitrary forwarding header)
 * @param {(ip: string) => Promise<string[]>} [options.reverseDns]
 * @param {(hostname: string, options: { all: true }) => Promise<Array<{address: string}>>} [options.forwardDns]
 * @param {number} [options.timeoutMs]
 * @returns {Promise<{verified: boolean, reason: string}>}
 */
export async function verifyGooglebotRequest({
  userAgent,
  ip,
  reverseDns = dns.reverse,
  forwardDns = dns.lookup,
  timeoutMs = 3_000,
} = {}) {
  if (typeof userAgent !== "string" || !GOOGLEBOT_USER_AGENT.test(userAgent)) {
    return { verified: false, reason: "user-agent-not-googlebot" };
  }

  const normalizedIp = normalizeIp(ip);
  if (!normalizedIp) return { verified: false, reason: "invalid-ip" };
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return { verified: false, reason: "invalid-timeout" };
  }

  let hostnames;
  try {
    hostnames = await withTimeout(reverseDns(normalizedIp), timeoutMs);
  } catch {
    return { verified: false, reason: "reverse-dns-failed" };
  }

  if (!Array.isArray(hostnames)) return { verified: false, reason: "reverse-dns-failed" };

  let sawForwardDnsError = false;
  for (const hostname of hostnames) {
    if (typeof hostname !== "string" || !GOOGLEBOT_PTR_HOSTNAME.test(hostname)) continue;
    try {
      const result = await withTimeout(forwardDns(hostname, { all: true }), timeoutMs);
      const addresses = addressesFromLookup(result).map(normalizeIp).filter(Boolean);
      if (addresses.includes(normalizedIp)) return { verified: true, reason: "verified" };
    } catch {
      sawForwardDnsError = true;
    }
  }

  return {
    verified: false,
    reason: sawForwardDnsError ? "forward-dns-failed" : "forward-dns-mismatch",
  };
}
