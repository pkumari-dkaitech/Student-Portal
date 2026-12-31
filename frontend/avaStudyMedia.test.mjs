import assert from "node:assert/strict";
import { findTeachingImage, isAvaStudyQuestion, sniffAvaPhoto, validateAvaPhoto } from "./avaStudyMedia.mjs";

assert.equal(isAvaStudyQuestion("What is insulin?"), true);
assert.equal(isAvaStudyQuestion("hello"), false);
assert.equal(isAvaStudyQuestion("Explain heart failure mechanism"), true);

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
assert.equal(sniffAvaPhoto(png, "image/png", "slide.png")?.mediaType, "image/png");
assert.throws(() => validateAvaPhoto({ data: Buffer.from("not-an-image"), contentType: "text/plain", filename: "notes.txt" }));

const image = await findTeachingImage("insulin receptor", {
  fetchImpl: async (url) => ({
    ok: true,
    json: async () =>
      String(url).includes("en.wikipedia.org")
        ? String(url).includes("list=search")
          ? { query: { search: [{ title: "Insulin receptor" }] } }
          : {
              query: {
                pages: {
                  1: {
                    title: "Insulin receptor",
                    pageimage: "Insulin_receptor.png",
                    thumbnail: { source: "https://upload.wikimedia.org/wikipedia/commons/thumb/example.png" },
                    fullurl: "https://en.wikipedia.org/wiki/Insulin_receptor",
                  },
                },
              },
            }
        : { query: { pages: {} } },
  }),
});
assert.equal(image?.url, "https://upload.wikimedia.org/wikipedia/commons/thumb/example.png");
assert.match(image?.title || "", /Insulin receptor/);

const unrelated = await findTeachingImage("asthma", {
  fetchImpl: async (url) => ({
    ok: true,
    json: async () =>
      String(url).includes("list=search")
        ? { query: { search: [{ title: "Human eye" }] } }
        : {
            query: {
              pages: {
                1: {
                  title: "File:Eye orbit anatomy anterior2.jpg",
                  imageinfo: [
                    {
                      mime: "image/jpeg",
                      thumburl: "https://upload.wikimedia.org/wikipedia/commons/thumb/eye.jpg",
                      descriptionurl: "https://commons.wikimedia.org/wiki/File:Eye_orbit_anatomy_anterior2.jpg",
                      extmetadata: { LicenseShortName: { value: "CC BY-SA 4.0" } },
                    },
                  ],
                },
              },
            },
          },
  }),
});
assert.equal(unrelated, null);

console.log("avaStudyMedia.test.mjs: ok");
