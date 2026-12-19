import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SceneArtwork } from "../dist/index.js";

const scenes = ["forest-breeze", "ocean-drift", "midnight-aurora", "farbound-journey"] as const;

test("scene previews and backgrounds resolve from the packaged page or the Web origin", t => {
  const page = new URL("file:///Ling%20Stack.app/Contents/Resources/web/index.html");
  const location = Object.getOwnPropertyDescriptor(globalThis, "location");
  t.after(() => {
    if (location) Object.defineProperty(globalThis, "location", location);
    else Reflect.deleteProperty(globalThis, "location");
  });
  for (const scene of scenes) {
    for (const compact of [false, true]) {
      const href = (url: URL) => {
        Object.defineProperty(globalThis, "location", { configurable: true, value: url });
        const markup = renderToStaticMarkup(createElement(SceneArtwork, { scene, compact }));
        const match = /<image\b[^>]*\bhref="([^"]+)"/u.exec(markup);
        assert.ok(match);
        return match[1];
      };
      const web = href(new URL("https://example.test/conversations/selected"));
      assert.match(web, /^\/themes\/ling-[a-z]+\/[\w-]+\.webp$/u);
      assert.equal(new URL(href(page), page).href, new URL(`.${web}`, page).href);
    }
  }
});
