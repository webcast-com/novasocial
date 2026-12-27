# Verified Googlebot request layer

`googlebot-verification.mjs` implements forward-confirmed reverse DNS (FCrDNS)
for Googlebot, Googlebot-Image, and Googlebot-Video requests. It is a Node.js
verification primitive, not a complete hosting deployment.

## Why this needs a server

The application currently builds a static export for GitHub Pages. Static files
cannot inspect the connecting IP or return a different response to a verified
crawler. A browser-side user-agent check, a client-side local-storage flag, or a
header supplied by the browser is not a verified exception.

Use a Node.js server or a Vercel **Node runtime** function/server in front of the
site. The FCrDNS implementation uses `node:dns`; it is not an Edge-runtime
middleware implementation.

## Integration checklist

1. **Obtain the immediate client IP safely.** Use the Node socket peer address,
   or the IP header supplied by a specifically configured trusted proxy. Do not
   accept an arbitrary `X-Forwarded-For` value from the internet.
2. **Pass the user agent and that IP to `verifyGooglebotRequest`.** The function
   requires a Googlebot user-agent hint and verifies the IP with PTR and forward
   DNS lookups. It fails closed on invalid input, DNS errors, timeouts, and
   forward-DNS mismatches.
3. **Render the response on the server.** For a verified request, render the same
   public page with the age gate open (for example, a server-provided initial
   confirmation value or a separate crawler HTML variant). Ordinary requests
   must continue to receive the gated page. Do not merely inject a local-storage
   write into the static HTML; hydration can overwrite it and non-JS crawls will
   not see the media.
4. **Keep the exception narrow.** Do not exempt private/authenticated content,
   do not serve different SEO-only content, and do not broaden the exception to
   AdsBot, GoogleOther, or other Google products without their own verification
   rules. Search Console's `Google-InspectionTool` is a separate crawler token;
   it is deliberately not included in the default Googlebot check.
5. **Isolate caches.** Do not let a shared cache serve an ungated crawler response
   to an ordinary user or vice versa. The safest initial choice is `no-store` for
   responses whose gate state depends on verification.
6. **Test the deployed request path.** Inspect logs for verification failures,
   then use Search Console URL Inspection/Live URL testing and the Crawl stats
   report. A successful local mock test is not proof that Google can fetch the
   media.

Illustrative integration shape (the IP extraction and renderer are host-specific):

```js
const verification = await verifyGooglebotRequest({
  userAgent: request.headers.get("user-agent"),
  ip: getTrustedImmediatePeerIp(request),
});

if (verification.verified) {
  return renderPublicPage({ ageConfirmedOnServer: true });
}
return renderPublicPage({ ageConfirmedOnServer: false });
```

Google also publishes CIDR ranges for common crawlers at
`https://developers.google.com/static/crawling/ipranges/common-crawlers.json`.
An IP-range allowlist can be used instead of, or in addition to, FCrDNS, but it
must be kept current and still requires the appropriate crawler user agent.

## Tests

```bash
npm run test:googlebot
```

The tests use injected DNS functions and do not make network requests.

## Current repository status

The verification module and tests are added. The existing static-export build
and GitHub Pages deployment have not been changed. The dynamic response-rendering
integration and deployment cutover remain separate work.
