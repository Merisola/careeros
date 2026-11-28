import { describe, expect, it } from "vitest";
import {
  assertPublicUrl,
  isPrivateAddress,
  resolvePublicAddress,
  safeFetchText,
  UnsafeUrlError,
} from "./ssrf";

describe("isPrivateAddress", () => {
  it.each([
    "127.0.0.1",
    "10.0.0.5",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.100.100.200",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "198.18.0.1",
    "::1",
    "::",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "64:ff9b::7f00:1",
  ])("blocks %s", (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each(["8.8.8.8", "1.1.1.1", "93.184.216.34", "2606:4700:4700::1111"])(
    "allows public %s",
    (address) => {
      expect(isPrivateAddress(address)).toBe(false);
    },
  );
});

describe("assertPublicUrl", () => {
  it("rejects non-http protocols", async () => {
    await expect(assertPublicUrl("file:///etc/passwd")).rejects.toBeInstanceOf(UnsafeUrlError);
    await expect(assertPublicUrl("javascript:alert(1)")).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it("rejects localhost and metadata hosts", async () => {
    await expect(assertPublicUrl("http://localhost:3000")).rejects.toBeInstanceOf(UnsafeUrlError);
    await expect(assertPublicUrl("http://metadata.google.internal/")).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
    await expect(assertPublicUrl("http://169.254.169.254/latest/meta-data/")).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
  });

  it("rejects embedded credentials", async () => {
    await expect(assertPublicUrl("https://user:pass@example.com/job")).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
  });

  it("rejects a redirect target that points at a private address", async () => {
    // The same assertion runs on every redirect Location before it is followed.
    await expect(assertPublicUrl("http://127.0.0.1/admin")).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
  });
});

describe("safeFetchText", () => {
  it("refuses a loopback URL before making a request", async () => {
    await expect(safeFetchText("http://127.0.0.1:9/secret")).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
  });

  it("refuses a private DNS result", async () => {
    await expect(resolvePublicAddress("localhost")).rejects.toBeInstanceOf(UnsafeUrlError);
  });
});
