import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { qrModules, qrSvg } from "../src/qr";

const PIXELS = 4;
const QUIET = 4;

function readBack(text: string): string | undefined {
  const modules = qrModules(text);
  const side = (modules.length + 2 * QUIET) * PIXELS;
  const image = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (modules[Math.floor(y / PIXELS) - QUIET]?.[Math.floor(x / PIXELS) - QUIET]) image.fill(0, (y * side + x) * 4, (y * side + x) * 4 + 3);
    }
  }
  return jsQR(image, side, side)?.data;
}

describe("the QR code of a pairing link", () => {
  it("reads back as the link", () => {
    const link = "https://outline.example.net/?pair=K7QM2-9XWPD";
    expect(readBack(link)).toBe(link);
  });

  it("reads back with a server address of 200 characters", () => {
    const server = `https://${"a-long-name.".repeat(20)}`.slice(0, 188) + ".example.net";
    expect(server).toHaveLength(200);
    const link = `https://outline.example.net/?pair=K7QM2-9XWPD&server=${encodeURIComponent(server)}`;
    expect(readBack(link)).toBe(link);
  });

  it("reads back at every length up to 400 bytes", () => {
    for (let length = 1; length <= 400; length += 7) expect(readBack("x".repeat(length))).toBe("x".repeat(length));
  });

  it("is the smallest size that fits", () => {
    expect([14, 15, 26, 27].map((length) => qrModules("x".repeat(length)).length)).toEqual([21, 25, 25, 29]);
  });

  it("draws one square per dark module, inside a quiet edge", () => {
    const svg = qrSvg("https://outline.example.net/?pair=K7QM2-9XWPD");
    const modules = qrModules("https://outline.example.net/?pair=K7QM2-9XWPD");
    expect(svg).toContain(`viewBox="0 0 ${modules.length + 8} ${modules.length + 8}"`);
    expect(svg.match(/h1v1h-1z/g)).toHaveLength(modules.flat().filter(Boolean).length);
    expect(svg).toContain("M4 4h1v1h-1z");
  });
});
