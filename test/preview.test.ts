import { describe, expect, it } from "vitest";
// @ts-expect-error vite ?raw import
import app from "../web/index.html?raw";
// @ts-expect-error vite ?raw import
import landing from "../web/public/landing/index.html?raw";
// @ts-expect-error vite ?raw import
import wrangler from "../wrangler.jsonc?raw";

const APP_URL = /"APP_URL": "([^"]+)"/.exec(wrangler)![1];

describe("link previews", () => {
  it.each([["app", app], ["landing", landing]])("%s page points its preview image at APP_URL", (_, html: string) => {
    expect(html).toContain(`<meta property="og:image" content="${APP_URL}/og.jpg">`);
    expect(html).toContain('<link rel="icon" href="/favicon.ico"');
  });
  it("only the landing page claims the root URL, so shared join links keep their own address", () => {
    expect(landing).toContain(`<meta property="og:url" content="${APP_URL}/">`);
    expect(app).not.toContain("og:url");
  });
});
