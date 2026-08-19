import assert from "node:assert/strict";
import test from "node:test";

import { createWikipediaTool } from "../src/tools/wikipedia-tool.mjs";

test("returns compact Wikipedia introductions with provenance", async () => {
  let requestedUrl;
  const tool = createWikipediaTool({
    fetchImpl: async (url) => {
      requestedUrl = url;
      return new Response(
        JSON.stringify({
          query: {
            pages: [
              { title: "Ada Lovelace", fullurl: "https://en.wikipedia.org/wiki/Ada_Lovelace", extract: `  ${"A".repeat(1_300)}  ` },
            ],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    },
  });

  const result = await tool.execute({ query: "Ada Lovelace" });

  assert.equal(requestedUrl.searchParams.get("gsrlimit"), "3");
  assert.equal(requestedUrl.searchParams.get("exintro"), "1");
  assert.equal(result.results[0].extract.length, 1_200);
  assert.equal(result.results[0].url, "https://en.wikipedia.org/wiki/Ada_Lovelace");
});

test("rejects empty and oversized queries before fetching", async () => {
  const tool = createWikipediaTool({ fetchImpl: () => assert.fail("fetch should not be called") });

  await assert.rejects(() => tool.execute({ query: "" }), /required/);
  await assert.rejects(() => tool.execute({ query: "x".repeat(201) }), /200 characters/);
});
