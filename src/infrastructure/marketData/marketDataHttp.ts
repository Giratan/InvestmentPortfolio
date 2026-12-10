import { lookup as dnsLookup } from "node:dns/promises";
import { isIP, BlockList } from "node:net";
import * as https from "node:https";
import type { MarketDataProviderView } from "../../application/marketData/MarketDataTypes.js";
import { MarketDataFetchError } from "../../application/marketData/MarketDataFetchError.js";

const requestTimeoutMilliseconds = 10_000;
const maximumResponseBytes = 1_000_000;
const publicIPv6Ranges = new BlockList();
const nonPublicIPv6Ranges = new BlockList();
const blockedIPv6Ranges = [
  { address: "2001::", prefix: 23 },
  { address: "2002::", prefix: 16 },
  { address: "3fff::", prefix: 20 }
] as const;

publicIPv6Ranges.addSubnet("2000::", 3, "ipv6");
for (const { address, prefix } of blockedIPv6Ranges) {
  nonPublicIPv6Ranges.addSubnet(address, prefix, "ipv6");
}

export function isPublicInternetAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const [first, second, third] = address.split(".").map(Number);
    return first !== undefined &&
      second !== undefined &&
      third !== undefined &&
      first !== 0 &&
      first !== 10 &&
      first !== 127 &&
      first < 224 &&
      !(first === 100 && second >= 64 && second <= 127) &&
      !(first === 169 && second === 254) &&
      !(first === 172 && second >= 16 && second <= 31) &&
      !(first === 192 && second === 0 && third === 0) &&
      !(first === 192 && second === 0 && third === 2) &&
      !(first === 192 && second === 88 && third === 99) &&
      !(first === 192 && second === 168) &&
      !(first === 198 && (second === 18 || second === 19)) &&
      !(first === 198 && second === 51 && third === 100) &&
      !(first === 203 && second === 0 && third === 113);
  }
  if (family === 6) {
    return publicIPv6Ranges.check(address, "ipv6") &&
      !nonPublicIPv6Ranges.check(address, "ipv6");
  }
  return false;
}

export function safePublicLookup(
  hostname: string,
  options: { all?: boolean },
  callback: (
    error: NodeJS.ErrnoException | null,
    address: string | Array<{ address: string; family: number }>,
    family?: number
  ) => void
): void {
  void dnsLookup(hostname, { all: true, verbatim: true }).then((addresses) => {
    if (
      addresses.length === 0 ||
      addresses.some(({ address }) => !isPublicInternetAddress(address))
    ) {
      const error = Object.assign(new Error("Unsafe destination address."), {
        code: "EACCES"
      });
      callback(error, options.all ? [] : "", 0);
      return;
    }

    if (options.all) {
      callback(null, addresses);
    } else {
      const selected = addresses[0]!;
      callback(null, selected.address, selected.family);
    }
  }).catch(() => {
    const error = Object.assign(new Error("Destination lookup failed."), {
      code: "EAI_AGAIN"
    });
    callback(error, options.all ? [] : "", 0);
  });
}

const secretQueryParameters = new Set([
  "accesskey",
  "accesstoken",
  "apikey",
  "auth",
  "authtoken",
  "authorization",
  "clientpassword",
  "clientsecret",
  "key",
  "password",
  "secret",
  "secretkey",
  "signature",
  "token"
]);

export function assertSafeMarketDataUrl(url: URL): void {
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const hasSecretQueryParameter = Array.from(url.searchParams.keys()).some((key) =>
    secretQueryParameters.has(key.toLowerCase().replace(/[-_]/g, ""))
  );
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash ||
    isIP(hostname) ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname === "host.docker.internal" ||
    hasSecretQueryParameter
  ) {
    throw new MarketDataFetchError("CONFIGURATION_ERROR");
  }
}

export function buildMarketDataRequestHeaders(
  provider: MarketDataProviderView
): Record<string, string> {
  const headers: Record<string, string> = {
    accept: "application/json",
    "accept-encoding": "identity",
    "user-agent": "InvestmentPortfolioMarketData/1.0"
  };

  if (provider.authType === "NONE") {
    if (provider.credentialEnvKey || provider.credentialHeaderName) {
      throw new MarketDataFetchError("CONFIGURATION_ERROR");
    }
  } else if (provider.authType === "BEARER_TOKEN_ENV") {
    const token = provider.credentialEnvKey
      ? process.env[provider.credentialEnvKey]?.trim()
      : undefined;
    if (
      !token ||
      !/^[A-Z_][A-Z0-9_]{0,190}$/.test(provider.credentialEnvKey ?? "") ||
      provider.credentialHeaderName
    ) {
      throw new MarketDataFetchError("CONFIGURATION_ERROR");
    }
    headers.authorization = `Bearer ${token}`;
  } else if (provider.authType === "API_KEY_HEADER_ENV") {
    const apiKey = provider.credentialEnvKey
      ? process.env[provider.credentialEnvKey]?.trim()
      : undefined;
    const forbiddenHeaders = new Set([
      "connection",
      "content-length",
      "cookie",
      "host",
      "keep-alive",
      "proxy-authorization",
      "set-cookie",
      "te",
      "trailer",
      "transfer-encoding",
      "upgrade"
    ]);
    if (
      !apiKey ||
      !/^[A-Z_][A-Z0-9_]{0,190}$/.test(provider.credentialEnvKey ?? "") ||
      !provider.credentialHeaderName ||
      !/^[A-Za-z0-9-]{1,64}$/.test(provider.credentialHeaderName) ||
      forbiddenHeaders.has(provider.credentialHeaderName.toLowerCase())
    ) {
      throw new MarketDataFetchError("CONFIGURATION_ERROR");
    }
    headers[provider.credentialHeaderName] = apiKey;
  } else if (provider.authType !== "API_KEY_QUERY_ENV") {
    throw new MarketDataFetchError("CONFIGURATION_ERROR");
  }

  return headers;
}

export function requestMarketDataJson(
  provider: MarketDataProviderView,
  url: URL
): Promise<unknown> {
  if (provider.authType === "API_KEY_QUERY_ENV") {
    const apiKey = provider.credentialEnvKey
      ? process.env[provider.credentialEnvKey]?.trim()
      : undefined;
    if (
      !apiKey ||
      !/^[A-Z_][A-Z0-9_]{0,190}$/.test(provider.credentialEnvKey ?? "") ||
      !provider.credentialHeaderName ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(provider.credentialHeaderName)
    ) {
      throw new MarketDataFetchError("CONFIGURATION_ERROR");
    }
    url.searchParams.set(provider.credentialHeaderName, apiKey);
  }
  const headers = buildMarketDataRequestHeaders(provider);
  const agent = new https.Agent({ lookup: safePublicLookup });
  try {
    return new Promise<unknown>((resolve, reject) => {
      let settled = false;
      const finish = (error: Error | null, value?: unknown): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timeout);
        if (error) {
          reject(error);
        } else {
          resolve(value);
        }
      };
      const timeout = setTimeout(() => {
        request.destroy();
        finish(new MarketDataFetchError("NETWORK_ERROR"));
      }, requestTimeoutMilliseconds);
      const request = https.request(url, {
        method: "GET",
        headers,
        agent
      }, (response) => {
        const statusCode = response.statusCode ?? 0;
        if (statusCode < 200 || statusCode >= 300) {
          response.resume();
          finish(new MarketDataFetchError("HTTP_ERROR"));
          return;
        }

        const contentType = response.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
        if (
          contentType !== "application/json" &&
          !contentType?.endsWith("+json")
        ) {
          response.resume();
          finish(new MarketDataFetchError("INVALID_RESPONSE"));
          return;
        }

        const chunks: Buffer[] = [];
        let responseBytes = 0;
        response.on("data", (chunk: Buffer | string) => {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          responseBytes += buffer.length;
          if (responseBytes > maximumResponseBytes) {
            response.destroy();
            finish(new MarketDataFetchError("INVALID_RESPONSE"));
            return;
          }
          chunks.push(buffer);
        });
        response.on("end", () => {
          try {
            const payload: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            finish(null, payload);
          } catch {
            finish(new MarketDataFetchError("INVALID_RESPONSE"));
          }
        });
        response.on("error", () => {
          finish(new MarketDataFetchError("NETWORK_ERROR"));
        });
      });

      request.on("error", () => {
        finish(new MarketDataFetchError("NETWORK_ERROR"));
      });
      request.end();
    });
  } finally {
    agent.destroy();
  }
}
