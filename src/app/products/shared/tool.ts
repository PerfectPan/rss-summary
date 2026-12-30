import type { RivusAutomationTemplate } from "@rivus/agent";
import type { RunAudit } from "../../../delivery/index.js";
import { Option, Schema } from "effect";

import { calendarDayAtOffset, omitUndefined } from "../../../kernel/index.js";
import type { RssAutomationPresentation } from "../../render/automation.js";

export type PresentedAutomationTemplate = RivusAutomationTemplate & {
  createPresentation(output: { occurrence: string; text: string }): RssAutomationPresentation;
};

export type RivusToolResult = {
  candidateCount: number;
  generatedAt: string;
  markdown: string;
  paperCandidateCount: number;
  windowLabel?: string;
  audit?: RunAudit;
};

const decodeNonEmptyString = Schema.decodeUnknownOption(Schema.NonEmptyString);
const decodeBoolean = Schema.decodeUnknownOption(Schema.Boolean);

function optionalField<T>(
  value: unknown,
  name: string,
  decode: (candidate: unknown) => Option.Option<T>,
  expected: string
): T | undefined {
  if (value === undefined) {
    return undefined;
  }
  const decoded = decode(value);
  if (Option.isNone(decoded)) {
    throw new Error(`${name} must be ${expected}.`);
  }
  return decoded.value;
}

function optionalString(value: unknown, name: string): string | undefined {
  return optionalField(value, name, decodeNonEmptyString, "a non-empty string");
}

export function optionalBoolean(value: unknown, name: string): boolean | undefined {
  return optionalField(value, name, decodeBoolean, "a boolean");
}

const decodeInputRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));
export const decodeToolString = Schema.decodeUnknownOption(Schema.String);

export function requireToolInput(value: unknown, tool: string): Record<string, unknown> {
  const decoded = decodeInputRecord(value);
  if (Option.isNone(decoded)) {
    throw new Error(`${tool} input must be an object.`);
  }
  return decoded.value;
}

export function optionalToolInput(value: unknown, tool: string): Record<string, unknown> {
  if (value === undefined) {
    return {};
  }
  return requireToolInput(value, tool);
}

export function briefBaseInput(input: Record<string, unknown>) {
  return {
    day: optionalString(input.day, "day"),
    occurrence: optionalString(input.occurrence, "occurrence"),
    onlyNew: optionalBoolean(input.onlyNew, "onlyNew")
  };
}

export function assertNotBothDayAndOccurrence(input: { day?: string; occurrence?: string }): void {
  if (input.day && input.occurrence) {
    throw new Error("day and occurrence cannot be used together.");
  }
}

export function occurrenceDayOf(input: { occurrence?: string }, timezoneOffset: string): string | undefined {
  return input.occurrence ? calendarDayAtOffset(input.occurrence, timezoneOffset) : undefined;
}

export function assertCalendarDay(day: string | undefined): void {
  if (day && !/^\d{4}-\d{2}-\d{2}$/u.test(day)) {
    throw new Error("day must use YYYY-MM-DD format.");
  }
}

export function rivusToolResult(
  document: {
    candidates: { category: string }[];
    generatedAt: string;
    windowLabel?: string;
    audit?: RunAudit;
  },
  markdown: string
): RivusToolResult {
  const paperCandidateCount = document.candidates.filter((candidate) => candidate.category === "paper").length;
  return omitUndefined({
    candidateCount: document.candidates.length - paperCandidateCount,
    generatedAt: document.generatedAt,
    markdown,
    paperCandidateCount,
    windowLabel: document.windowLabel || undefined,
    audit: document.audit || undefined
  });
}
