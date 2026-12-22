import { describe, expect, it } from "vitest";
import { attachmentTitle, showsInPlace } from "../src/attachmentTitle";
import { attachmentLink, typeFromName } from "../src/attachmentLinks";

const hash = "a".repeat(64);

describe("a video attachment", () => {
  it("is told by its name, in any case", () => {
    for (const name of ["clip.mp4", "clip.M4V", "clip.webm", "Clip.MOV"]) expect(attachmentTitle(`[${name}](att:${hash})`)?.video).toBe(true);
    for (const name of ["clip.mp3", "clip.webm.txt", "mp4"]) expect(attachmentTitle(`[${name}](att:${hash})`)?.video).toBe(false);
  });

  it("shows in place, as a picture does, and other files do not", () => {
    expect(showsInPlace(attachmentTitle(`[clip.webm](att:${hash})`))).toBe(true);
    expect(showsInPlace(attachmentTitle(`![shot.png](att:${hash})`))).toBe(true);
    expect(showsInPlace(attachmentTitle(`[plan.md](att:${hash})`))).toBe(false);
    expect(showsInPlace(null)).toBe(false);
  });

  it("is uploaded with the type its name gives and linked with no !", () => {
    expect(["a.mp4", "a.m4v", "a.webm", "a.mov"].map(typeFromName)).toEqual(["video/mp4", "video/mp4", "video/webm", "video/quicktime"]);
    expect(attachmentLink("clip.webm", hash, typeFromName("clip.webm"))).toBe(`[clip.webm](att:${hash})`);
  });
});
