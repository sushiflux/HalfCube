// Brings a document of the test into the program the way a reload brings one back: through the copy the page keeps in the session storage.
import type { Page } from "@playwright/test";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import type { AppUnderTest } from "./fixtures.ts";

const SESSION_KEY = "halfcube.session.document.2";

/**
 * Opens `path` with `doc` as the stored document, from a page the test has already worked in. That page writes its last changes a moment after they were
 * made, at the latest when it goes away, so that a reload loses nothing: a document stored while it is still open would be replaced by its own.
 * It is therefore left first, and the document is stored from a page of the same origin that runs no code.
 */
export async function reopenWithStored(app: AppUnderTest, doc: unknown, path: string): Promise<Page> {
  const { page } = app;
  await app.leave();
  await page.evaluate(([key, text]) => sessionStorage.setItem(key!, text!), [SESSION_KEY, serializeDocument(doc as never)]);
  await page.goto(app.url(path));
  return page;
}
