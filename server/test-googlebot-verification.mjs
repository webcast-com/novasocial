import assert from "node:assert/strict";
import test from "node:test";
import { verifyGooglebotRequest } from "./googlebot-verification.mjs";

const GOOGLEBOT_UA = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const IP = "66.249.66.1";
const HOSTNAME = "crawl-66-249-66-1.googlebot.com";

function dnsFixture({ reverse = [HOSTNAME], forward = [{ address: IP, family: 4 }] } = {}) {
  const calls = { reverse: [], forward: [] };
  return {
    calls,
    reverseDns: async (ip) => {
      calls.reverse.push(ip);
      if (reverse instanceof Error) throw reverse;
      return reverse;
    },
    forwardDns: async (hostname, options) => {
      calls.forward.push({ hostname, options });
      if (forward instanceof Error) throw forward;
      return forward;
    },
  };
}

test("accepts Googlebot, Googlebot-Image, and Googlebot-Video user agents", async () => {
  for (const userAgent of [GOOGLEBOT_UA, "Googlebot-Image/1.0", "Googlebot-Video/1.0"]) {
    const fixture = dnsFixture();
    const result = await verifyGooglebotRequest({ userAgent, ip: IP, ...fixture });
    assert.equal(result.verified, true, userAgent);
  }
});

test("does not trust a user-agent-only request or a lookalike token", async () => {
  for (const userAgent of ["", "NotGooglebot/2.1", "Googlebot.evil", "AdsBot-Google/2.1", "Google-InspectionTool/1.0"]) {
    const fixture = dnsFixture();
    const result = await verifyGooglebotRequest({ userAgent, ip: IP, ...fixture });
    assert.equal(result.verified, false, userAgent);
    assert.equal(result.reason, "user-agent-not-googlebot");
    assert.equal(fixture.calls.reverse.length, 0);
  }
});

test("rejects an invalid or missing client IP without doing DNS", async () => {
  for (const ip of [undefined, "not-an-ip", "66.249.66.1.example"]) {
    const fixture = dnsFixture();
    const result = await verifyGooglebotRequest({ userAgent: GOOGLEBOT_UA, ip, ...fixture });
    assert.equal(result.verified, false);
    assert.equal(result.reason, "invalid-ip");
    assert.equal(fixture.calls.reverse.length, 0);
  }
});

test("requires the PTR hostname to be a complete Googlebot DNS name", async () => {
  for (const reverse of [
    ["crawl-66-249-66-1.googlebot.com.example.net"],
    ["fakegooglebot.com"],
    ["googlebot.com"],
    ["crawl-66-249-66-1.googlebot.com.evil"],
  ]) {
    const fixture = dnsFixture({ reverse });
    const result = await verifyGooglebotRequest({ userAgent: GOOGLEBOT_UA, ip: IP, ...fixture });
    assert.equal(result.verified, false, reverse[0]);
    assert.equal(fixture.calls.forward.length, 0);
  }
});

test("accepts a valid PTR and forward-confirmed address", async () => {
  const fixture = dnsFixture();
  const result = await verifyGooglebotRequest({ userAgent: GOOGLEBOT_UA, ip: IP, ...fixture });
  assert.deepEqual(result, { verified: true, reason: "verified" });
  assert.deepEqual(fixture.calls.reverse, [IP]);
  assert.deepEqual(fixture.calls.forward, [{ hostname: HOSTNAME, options: { all: true } }]);
});

test("accepts the geo Googlebot PTR mask and trailing DNS dot", async () => {
  const geoHostname = "geo-crawl-35-247-243-240.geo.googlebot.com.";
  const geoIp = "35.247.243.240";
  const fixture = dnsFixture({ reverse: [geoHostname], forward: [{ address: geoIp, family: 4 }] });
  const result = await verifyGooglebotRequest({ userAgent: GOOGLEBOT_UA, ip: geoIp, ...fixture });
  assert.equal(result.verified, true);
});

test("rejects a forward lookup that does not return the original IP", async () => {
  const fixture = dnsFixture({ forward: [{ address: "66.249.66.2", family: 4 }] });
  const result = await verifyGooglebotRequest({ userAgent: GOOGLEBOT_UA, ip: IP, ...fixture });
  assert.equal(result.verified, false);
  assert.equal(result.reason, "forward-dns-mismatch");
});

test("fails closed when reverse or forward DNS fails", async () => {
  const reverseFailure = dnsFixture({ reverse: new Error("NXDOMAIN") });
  assert.equal((await verifyGooglebotRequest({ userAgent: GOOGLEBOT_UA, ip: IP, ...reverseFailure })).verified, false);

  const forwardFailure = dnsFixture({ forward: new Error("DNS unavailable") });
  const result = await verifyGooglebotRequest({ userAgent: GOOGLEBOT_UA, ip: IP, ...forwardFailure });
  assert.equal(result.verified, false);
  assert.equal(result.reason, "forward-dns-failed");
});

test("checks every valid PTR hostname and accepts a matching forward result", async () => {
  const fixture = dnsFixture({
    reverse: ["not-google.example", HOSTNAME],
    forward: [{ address: IP, family: 4 }],
  });
  const result = await verifyGooglebotRequest({ userAgent: GOOGLEBOT_UA, ip: IP, ...fixture });
  assert.equal(result.verified, true);
  assert.equal(fixture.calls.forward.length, 1);
});

test("normalizes IPv4-mapped IPv6 addresses before comparison", async () => {
  const fixture = dnsFixture({ forward: [{ address: IP, family: 4 }] });
  const result = await verifyGooglebotRequest({ userAgent: GOOGLEBOT_UA, ip: `::ffff:${IP}`, ...fixture });
  assert.equal(result.verified, true);
  assert.deepEqual(fixture.calls.reverse, [IP]);
});
