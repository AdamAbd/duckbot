import { describe, expect, it } from "vite-plus/test";
import { publicHttpsAddress } from "./web-address";

describe("publicHttpsAddress", () => {
  it.each([
    ["https://example.org/news?x=1", "https://example.org/news?x=1"],
    ["https://EXAMPLE.org", "https://example.org/"],
    ["https://bücher.de/", "https://xn--bcher-kva.de/"],
  ])("permits %s", (text, href) => {
    expect(publicHttpsAddress(text)).toBe(href);
    expect(publicHttpsAddress(href)).toBe(href);
  });

  it.each([
    "not a url",
    "http://example.org/",
    "ftp://example.org/",
    "file:///etc/passwd",
    "https://user:pass@example.org/",
    "https://user@example.org/",
    "https://localhost/",
    "https://LOCALHOST./",
    "https://a.localhost/",
    "https://printer.local/",
    "https://metadata.google.internal/computeMetadata/v1/",
    "https://router/",
    "https://127.0.0.1/",
    "https://127.0.0.1./",
    "https://10.0.0.1/",
    "https://192.168.1.1/",
    "https://169.254.169.254/latest/meta-data/",
    "https://2130706433/",
    "https://0x7f000001/",
    "https://0x7f.1/",
    "https://0177.0.0.1/",
    "https://127.1/",
    "https://%31%32%37.0.0.1/",
    "https://１２７.0.0.1/",
    "https://[::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://[fe80::1]/",
    "https://[fd00:ec2::254]/",
    "https://[2606:4700::1111]/",
    "https://1.1.1.1/",
  ])("refuses %s", (text) => {
    expect(publicHttpsAddress(text)).toBeNull();
  });
});
