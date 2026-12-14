/**
 * Task-flow step 5: communicate the matching results through an LLM.
 *
 * This is the only file that imports the AI SDK or a model provider. The
 * rest of the codebase sees the MatchNarrator port from domain.ts.
 */
import { generateText } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import type { LlmConfig } from "../config.ts";
import type {
  LlmUsage,
  MatchNarrator,
  Narration,
  NarrationInput,
} from "../domain.ts";
import { buildPrompt, SYSTEM_INSTRUCTIONS, templateMessage } from "./prompt.ts";

function fallback(
  input: NarrationInput,
  reason: string,
  latencyMs: number | null,
): Narration {
  const llm: LlmUsage = {
    used: false,
    model: null,
    latencyMs,
    inputTokens: null,
    outputTokens: null,
    fallbackReason: reason,
  };
  return { message: templateMessage(input), llm };
}

export function createLlmNarrator(config: LlmConfig): MatchNarrator {
  return {
    async narrate(input: NarrationInput): Promise<Narration> {
      if (!config.apiKey) return fallback(input, "missing_api_key", null);

      const startedAt = performance.now();
      const elapsed = () => Math.round(performance.now() - startedAt);
      try {
        const anthropic = createAnthropic({ apiKey: config.apiKey });
        const result = await generateText({
          model: anthropic(config.model),
          instructions: SYSTEM_INSTRUCTIONS,
          prompt: buildPrompt(input),
          // A ceiling, not a target: the model's thinking shares this budget.
          maxOutputTokens: 16_000,
          maxRetries: 2,
          timeout: config.timeoutMs,
          providerOptions: {
            anthropic: {
              // A short, friendly message does not need deep reasoning.
              effort: "low",
              // If the model declines, the API retries on a fallback model.
              fallbacks: "default",
            },
          },
        });

        const message = result.text.trim();
        if (result.finishReason !== "stop") {
          return fallback(
            input,
            `finish_reason_${result.finishReason}`,
            elapsed(),
          );
        }
        if (message.length === 0) {
          return fallback(input, "empty_response", elapsed());
        }
        return {
          message,
          llm: {
            used: true,
            model: result.response.modelId,
            latencyMs: elapsed(),
            inputTokens: result.usage.inputTokens ?? null,
            outputTokens: result.usage.outputTokens ?? null,
            fallbackReason: null,
          },
        };
      } catch (error) {
        // The matches are already stored; a model outage must not fail the request.
        console.error("LLM narration failed, using template:", error);
        return fallback(input, "llm_error", elapsed());
      }
    },
  };
}
