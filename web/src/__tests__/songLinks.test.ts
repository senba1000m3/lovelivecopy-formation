import { describe, expect, it } from "vitest";
import { readSongIdFromUrl, songPath } from "../lib/songLoader";

describe("song links", () => {
  const id = "XohHORfR39E";
  it.each([
    songPath(id), "/lovelivecopy-formation/songs/XohHORfR39E/",
    "/#/songs/XohHORfR39E", "/#/XohHORfR39E", "/?song=XohHORfR39E",
  ])("opens the song from %s", path => {
    expect(readSongIdFromUrl(new URL(path, "https://example.org"))).toBe(id);
  });
  it("handles malformed links", () => {
    expect(readSongIdFromUrl(new URL("https://example.org/songs/%ZZ/"))).toBeNull();
  });
});
