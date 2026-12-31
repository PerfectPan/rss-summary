import { expect, it } from "vite-plus/test";

import { normalizeHttpProvider, validateBudgetOptions } from "./budget.js";

it("rejects blank budget options", () => {
  expect(() =>
    validateBudgetOptions({
      dailyLimit: 1,
      monthlyLimit: 1,
      cacheTtlMs: 0,
      stateFile: " ",
      timezoneOffset: "+08:00"
    })
  ).toThrow("News search budgets, cache TTL and state file must be valid.");
});

it("strips HTTP credentials, queries and trailing slashes, and keeps other schemes verbatim", () => {
  expect(normalizeHttpProvider("https://user:secret-key@search.example.com/web_search/?key=secret-key")).toBe(
    "https://search.example.com/web_search"
  );
  expect(normalizeHttpProvider("grok://cli/v1/custom-model")).toBe("grok://cli/v1/custom-model");
  expect(() => normalizeHttpProvider("not a url")).toThrow("Invalid URL");
});
