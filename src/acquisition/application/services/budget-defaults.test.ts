import { expect, it } from "vite-plus/test";

import { searchBudgetDefaults } from "./budget-defaults.js";

it("keeps the historical search allowance in one place", () => {
  expect(searchBudgetDefaults).toEqual({
    grok: { dailyLimit: 12, monthlyLimit: 360 },
    doubao: { dailyLimit: 14, monthlyLimit: 420 },
    deepseek: { dailyLimit: 14, monthlyLimit: 420 },
    cacheTtlMinutes: 360,
    stateFile: ".state/news-search.json"
  });
});
