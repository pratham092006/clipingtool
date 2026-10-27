import { createHmac, timingSafeEqual } from "node:crypto";
export function createMediaSigner(secret) {
  if (!secret || secret.length < 32)
    throw new Error(
      "MEDIA_SIGNING_SECRET must contain at least 32 characters.",
    );
  const mac = (pathname, expires) =>
    createHmac("sha256", secret)
      .update(`${pathname}\n${expires}`)
      .digest("hex");
  return {
    sign(pathname, now = Date.now()) {
      const expires = Math.floor(now / 1000) + 3600;
      return `${pathname}?expires=${expires}&signature=${mac(pathname, expires)}`;
    },
    verify(pathname, expires, signature, now = Date.now()) {
      if (
        !/^\d{10}$/.test(String(expires)) ||
        !/^[a-f0-9]{64}$/.test(String(signature))
      )
        return false;
      const expiry = Number(expires),
        current = Math.floor(now / 1000);
      if (expiry < current || expiry > current + 3600) return false;
      return timingSafeEqual(
        Buffer.from(signature, "hex"),
        Buffer.from(mac(pathname, expires), "hex"),
      );
    },
  };
}
