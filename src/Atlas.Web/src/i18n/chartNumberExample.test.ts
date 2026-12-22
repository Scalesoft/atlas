import { parseChartNumber } from "@atlas/markdown/plugins/charts";
import { expect, it } from "vitest";
import plugins from "./markdown-plugins.en";

it("the number the English error suggests for a chart's cell is one the chart takes", () => {
  const example = plugins.charts!.notANumber("x").match(/example (.+)\.$/)![1]!;
  expect(parseChartNumber(example)).toBe(1234.5);
});
