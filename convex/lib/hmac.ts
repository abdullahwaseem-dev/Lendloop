/**
 * HMAC-SHA256 signing for Convex <-> n8n traffic, using WebCrypto so the
 * same code runs in Convex actions and HTTP actions. The shared secret
 * lives only in environment variables / n8n credentials.
 */

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signPayload(
  secret: string,
  payload: string,
): Promise<string> {
  const key = await hmacKey(secret);
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload),
  );
  return `sha256=${toHex(signature)}`;
}

/** Constant-time verification via WebCrypto's verify(). */
export async function verifyPayload(
  secret: string,
  payload: string,
  signatureHeader: string | null,
): Promise<boolean> {
  if (!signatureHeader?.startsWith("sha256=")) return false;
  const hex = signatureHeader.slice("sha256=".length);
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return false;
  const bytes = new Uint8Array(
    hex.match(/.{2}/g)!.map((pair) => parseInt(pair, 16)),
  );
  const key = await hmacKey(secret);
  return await crypto.subtle.verify(
    "HMAC",
    key,
    bytes,
    new TextEncoder().encode(payload),
  );
}
