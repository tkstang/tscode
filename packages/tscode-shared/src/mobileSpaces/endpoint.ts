import { parseUrl } from "@t3tools/shared/url";

export function publisherEndpoint(input: string): string | null {
  const value = input.trim();
  if (!/^https?:\/\//iu.test(value) || /[\s\\?#@]/u.test(value)) return null;
  const url = parseUrl(value);
  if (!url?.hostname || url.pathname !== "/spaces") return null;
  const loopback =
    url.hostname === "localhost" ||
    url.hostname === "[::1]" ||
    /^127(?:\.\d{1,3}){3}$/u.test(url.hostname);
  return url.protocol === "https:" || (url.protocol === "http:" && loopback) ? url.href : null;
}
