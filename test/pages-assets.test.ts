import { it, expect } from "vitest";
import { assertPublicAsset } from "../scripts/lib/pages-assets.mjs";

it.each(["http://localhost:8081", "//127.0.0.1:8090", "https://[::1]", "LOCALHOST", "0.0.0.0"])(
  "rejects %s even inside a bundled asset",
  (url) => {
    expect(() => assertPublicAsset("assets/main.js", JSON.stringify({ url }))).toThrow(
      "Local address",
    );
  },
);
it("accepts the live desk", () => {
  expect(() => assertPublicAsset("links.json", "https://blood-bridge-aqu.pages.dev")).not.toThrow();
});
