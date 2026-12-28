// @light-fp adapter -- example model
/**
 * A model with fixed answers, so that the example needs no API key. For a real
 * model, use `claudeProvider()` from `@srdjan/hsx-genui/claude`.
 */
import type { AIProvider, StreamEvent, ToolCall } from "@srdjan/hsx-genui";

const callFor = (question: string): Omit<ToolCall, "id"> | undefined => {
  const city = question.match(/weather in ([\p{L} ]+)/iu)?.[1].trim();
  if (city) {
    return { name: "hsx-demo-weather", arguments: { city, celsius: 18 } };
  }
  if (/sales/i.test(question)) {
    return {
      name: "hsx-demo-sales",
      arguments: {
        quarters: [{ name: "Q1", sold: 120 }, { name: "Q2", sold: 180 }],
      },
    };
  }
};

export const scriptedProvider: AIProvider = {
  async *stream(messages): AsyncIterable<StreamEvent> {
    const last = messages.at(-1);
    const call = last?.role === "user" ? callFor(last.content) : undefined;
    if (call) {
      yield { tag: "tool_call", call: { ...call, id: crypto.randomUUID() } };
    } else {
      yield {
        tag: "text",
        content: last?.role === "tool_result"
          ? "These are the values that I have."
          : "Ask for the weather in a city, or for the sales.",
      };
    }
    yield { tag: "done" };
  },
};
