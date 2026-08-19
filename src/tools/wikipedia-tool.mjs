const DEFAULT_ENDPOINT = "https://en.wikipedia.org/w/api.php";

function cleanText(text, limit) {
  return String(text ?? "").replace(/\s+/g, " ").trim().slice(0, limit);
}

export function createWikipediaTool({ fetchImpl = fetch, endpoint = DEFAULT_ENDPOINT } = {}) {
  return {
    name: "wikipedia_search",
    description: "Search English Wikipedia for concise background on notable people, places, events, and concepts.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "A short Wikipedia search query" },
      },
      required: ["query"],
      additionalProperties: false,
    },
    async execute(input, { signal } = {}) {
      const query = typeof input?.query === "string" ? input.query.trim() : "";
      if (!query) throw new Error("Wikipedia query is required");
      if (query.length > 200) throw new Error("Wikipedia query must not exceed 200 characters");

      const url = new URL(endpoint);
      for (const [key, value] of Object.entries({
        action: "query",
        format: "json",
        formatversion: "2",
        generator: "search",
        gsrsearch: query,
        gsrlimit: "3",
        prop: "extracts|info",
        exintro: "1",
        explaintext: "1",
        inprop: "url",
        origin: "*",
      })) {
        url.searchParams.set(key, value);
      }

      const response = await fetchImpl(url, {
        headers: { accept: "application/json", "user-agent": "DexterootAgent/0.1" },
        signal,
      });
      if (!response.ok) throw new Error(`Wikipedia returned ${response.status}`);
      const body = await response.json();
      const pages = Array.isArray(body.query?.pages) ? body.query.pages : [];
      return {
        query,
        results: pages.slice(0, 3).map((page) => ({
          title: cleanText(page.title, 200),
          url: page.fullurl,
          extract: cleanText(page.extract, 1_200),
        })),
      };
    },
  };
}
