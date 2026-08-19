export type SourceConnection = "rss" | "api" | "ats" | "web" | "manual";

export function inferSourceType(url: string, selectedType: SourceConnection): SourceConnection {
  const normalized = url.toLowerCase();
  if (/greenhouse\.io|jobs\.lever\.co|ashbyhq\.com/.test(normalized)) return "ats";
  if (/\.xml(?:\?|$)|\.rss(?:\?|$)|\/feed(?:\/|\?|$)/.test(normalized)) return "rss";
  return selectedType === "manual" ? "web" : selectedType;
}

export function publicSourceUrlError(url: string) {
  const parsed = new URL(url);
  const hostname = parsed.hostname.toLowerCase();
  const isPrivateAddress = /^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(hostname) || hostname.endsWith(".local");
  return parsed.protocol !== "https:" || isPrivateAddress ? "Sources must use a public HTTPS URL." : null;
}
