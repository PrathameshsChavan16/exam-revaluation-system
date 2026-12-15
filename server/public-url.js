const { AsyncLocalStorage } = require("node:async_hooks");
const config = require("./config");

// Builds the website address that is put inside email links.
//
// If APP_URL in .env is a real public address (for example https://ers.mysite.com) it is always used.
// If APP_URL is left as 127.0.0.1 / localhost, the address is taken from the request instead, so links
// also work when the site is shared through VS Code port forwarding, ngrok or a Cloudflare tunnel.
// Only known tunnel domains (or hosts listed in PUBLIC_HOSTS) are accepted, so a fake Host header
// cannot be used to put someone else's website into a password reset email.

const requestContext = new AsyncLocalStorage();
const tunnelDomains = [".devtunnels.ms", ".ngrok-free.app", ".ngrok.app", ".ngrok.io", ".trycloudflare.com"];
const extraHosts = (process.env.PUBLIC_HOSTS || "")
  .split(",")
  .map((host) => host.trim().toLowerCase())
  .filter(Boolean);

let lastPublicUrl = null;

function isLocalAddress(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?$/i.test(url);
}

function isAllowedHost(host) {
  const name = host.replace(/:\d+$/, "");
  return extraHosts.includes(name) || tunnelDomains.some((domain) => name.endsWith(domain));
}

function urlFromRequest(req) {
  const forwardedHost = String(req.get("x-forwarded-host") || "").split(",")[0].trim();
  const host = (forwardedHost || String(req.get("host") || "")).toLowerCase();
  if (!/^[a-z0-9.-]+(:\d+)?$/.test(host) || !isAllowedHost(host)) return null;
  return `https://${host}`;
}

// Express middleware: remember the public address of the current request.
function track(req, res, next) {
  const url = urlFromRequest(req);
  if (url) lastPublicUrl = url;
  requestContext.run({ url }, next);
}

function publicUrl() {
  if (!isLocalAddress(config.appUrl)) return config.appUrl;
  const current = requestContext.getStore();
  if (current && current.url) return current.url;
  return lastPublicUrl || config.appUrl;
}

module.exports = { track, publicUrl };
