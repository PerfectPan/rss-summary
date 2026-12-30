import { describe, expect, it } from "vite-plus/test";

import { parseFeedSubscriptions, parseIndustrySources } from "./catalog.js";

describe("source catalog adapters", () => {
  it("parses URL shorthands and typed feed objects", () => {
    expect(
      parseFeedSubscriptions(
        JSON.stringify([
          "https://www.example.com/feed.xml",
          { url: " https://blog.example.com/feed ", name: "  ", tags: [" ai ", "", "news"] },
          { type: "rss", url: "https://rss.example.com/index.xml", name: "Example Feed" }
        ])
      )
    ).toEqual([
      { name: "example.com", url: "https://www.example.com/feed.xml", tags: [] },
      { name: "blog.example.com", url: "https://blog.example.com/feed", tags: ["ai", "news"] },
      { name: "Example Feed", url: "https://rss.example.com/index.xml", tags: [] }
    ]);
  });

  it("rejects malformed feed configurations with historical messages", () => {
    expect(() => parseFeedSubscriptions("{")).toThrow(SyntaxError);
    expect(() => parseFeedSubscriptions("{}")).toThrow("RSS feed configuration must be a JSON array.");
    expect(() => parseFeedSubscriptions("[null]")).toThrow("Each RSS feed must be a URL string or an object.");
    expect(() => parseFeedSubscriptions("[123]")).toThrow("Each RSS feed must be a URL string or an object.");
    expect(() => parseFeedSubscriptions("[[]]")).toThrow("Each RSS feed must be a URL string or an object.");
    expect(() => parseFeedSubscriptions("[{}]")).toThrow("RSS feed url is required.");
    expect(() => parseFeedSubscriptions('[{"type":"page","url":"https://example.com"}]')).toThrow(
      "Personal feed configuration only supports RSS or Atom sources."
    );
    expect(() => parseFeedSubscriptions('[{"type":123,"url":"https://example.com"}]')).toThrow(
      "Personal feed configuration only supports RSS or Atom sources."
    );
    expect(() => parseFeedSubscriptions('[{"url":"ftp://example.com"}]')).toThrow(
      "RSS feed url must use http or https."
    );
    expect(() => parseFeedSubscriptions('[{"url":"not-a-url"}]')).toThrow("RSS feed url must be a valid URL.");
    expect(() => parseFeedSubscriptions('[{"url":"https://example.com","tags":"ai"}]')).toThrow(
      "RSS feed tags must be an array of strings."
    );
    expect(() => parseFeedSubscriptions('[{"url":"https://example.com","tags":[1]}]')).toThrow(
      "RSS feed tags must be an array of strings."
    );
  });

  it("parses industry feed and page sources and enforces pathPrefixes", () => {
    expect(
      parseIndustrySources(
        JSON.stringify([
          "https://www.example.com/feed.xml",
          { type: "rss", url: "https://example.com/rss.xml", name: "Feed", tags: ["t"] },
          {
            type: "page",
            url: "https://www.example.com/news",
            pathPrefixes: [" /news/ "],
            tags: [" news "]
          }
        ])
      )
    ).toEqual([
      { name: "example.com", url: "https://www.example.com/feed.xml", tags: [] },
      { name: "Feed", url: "https://example.com/rss.xml", tags: ["t"] },
      {
        type: "page",
        name: "example.com",
        url: "https://www.example.com/news",
        pathPrefixes: ["/news/"],
        tags: ["news"]
      }
    ]);

    expect(() => parseIndustrySources("{}")).toThrow("Industry source configuration must be a JSON array.");
    expect(() => parseIndustrySources("[false]")).toThrow("Each industry source must be a URL string or an object.");
    expect(() => parseIndustrySources('[{"type":"atom","url":"https://example.com"}]')).toThrow(
      "Industry source type must be either 'rss' or 'page'."
    );
    expect(() => parseIndustrySources('[{"type":1,"url":"https://example.com"}]')).toThrow(
      "Industry source type must be either 'rss' or 'page'."
    );
    expect(() => parseIndustrySources('[{"type":"page","url":"https://example.com"}]')).toThrow(
      "Web page source pathPrefixes must be an array of strings."
    );
    expect(() =>
      parseIndustrySources('[{"type":"page","url":"https://example.com","pathPrefixes":["news/"]}]')
    ).toThrow("Web page source pathPrefixes must contain absolute path prefixes.");
    expect(() => parseIndustrySources('[{"type":"page","url":"https://example.com","pathPrefixes":[]}]')).toThrow(
      "Web page source pathPrefixes must contain absolute path prefixes."
    );
  });
});
