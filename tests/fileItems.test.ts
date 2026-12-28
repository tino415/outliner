import { describe, expect, it } from "vitest";
import { fileOf, nameOfFile, showsInPlace, sizeText, typeFromName } from "../src/fileItems";
import { newItem } from "../src/model";

const fileNamed = (name: string) => fileOf(newItem("root", name, { type: "file" }));

describe("a file item", () => {
  it("is told by its type, whatever its text", () => {
    expect(fileOf(newItem("root", "shot.png", {}))).toBeNull();
    expect(fileNamed("shot.png")).toMatchObject({ name: "shot.png", image: true, video: false });
  });

  it("is a video by its name, in any case", () => {
    for (const name of ["clip.mp4", "clip.M4V", "clip.webm", "Clip.MOV"]) expect(fileNamed(name)?.video).toBe(true);
    for (const name of ["clip.mp3", "clip.webm.txt", "mp4"]) expect(fileNamed(name)?.video).toBe(false);
  });

  it("shows in place as a picture or a video, and as its name otherwise", () => {
    expect(["clip.webm", "shot.png", "plan.md"].map((name) => showsInPlace(fileNamed(name)))).toEqual([true, true, false]);
    expect(showsInPlace(null)).toBe(false);
  });

  it("is uploaded with the type its name gives", () => {
    expect(["a.mp4", "a.m4v", "a.webm", "a.mov", "a.xyz"].map(typeFromName)).toEqual(["video/mp4", "video/mp4", "video/webm", "video/quicktime", "application/octet-stream"]);
  });
});

describe("nameOfFile", () => {
  it("adds the ending a picture, a video or a page needs to be told by", () => {
    expect(nameOfFile("shot", "image/png")).toBe("shot.png");
    expect(nameOfFile("shot.jpg", "image/png")).toBe("shot.jpg");
    expect(nameOfFile("Report v1.2", "text/html")).toBe("Report v1.2.html");
    expect(nameOfFile("notes", "text/plain")).toBe("notes");
  });

  it("names a file that has no name, on one line", () => {
    expect(nameOfFile("", "image/png")).toBe("pasted.png");
    expect(nameOfFile("", "")).toBe("file");
    expect(nameOfFile("two\nlines.png", "image/png")).toBe("two lines.png");
  });
});

describe("sizeText", () => {
  it("reads as bytes, kilobytes or megabytes, one decimal under ten", () => {
    expect(sizeText(812)).toBe("812 B");
    expect(sizeText(14 * 1024)).toBe("14 KB");
    expect(sizeText(Math.round(1.4 * 1024 * 1024))).toBe("1.4 MB");
    expect(sizeText(2 * 1024 * 1024)).toBe("2 MB");
    expect(sizeText(1024 * 1024 - 1)).toBe("1 MB");
  });
});
