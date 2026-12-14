/**
 * Task-flow step 5: communicate the matching results through an LLM.
 *
 * This is the only file that imports the AI SDK or a model provider. The
 * rest of the codebase sees the MatchNarrator port from domain.ts.
 */
import { generateText } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import type { LlmConfig } from "../config.ts";
import type { LlmUsage, MatchNarrator, Narration } from "../domain.ts";
import {
  buildPartnerPrompt,
  buildPrompt,
  PARTNER_INSTRUCTIONS,
  partnerTemplateMessage,
  SYSTEM_INSTRUCTIONS,
  templateMessage,
} from "./prompt.ts";

/** One message to write: what to ask the model, and what to say without it. */
interface MessageRequest {
  instructions: string;
  prompt: string;
  /** The deterministic text used when the model cannot answer. */
  template: () => string;
}

/**
 * Asks the model for one message. Never throws: a missing key, a timeout, an
 * API error, a refusal or an empty reply all yield the template, with the
 * reason recorded.
 */
async function write(
  config: LlmConfig,
  request: MessageRequest,
): Promise<Narration> {
  const fallback = (reason: string, latencyMs: number | null): Narration => {
    const llm: LlmUsage = {
      used: false,
      model: null,
      latencyMs,
      inputTokens: null,
      outputTokens: null,
      fallbackReason: reason,
    };
    return { message: request.template(), llm };
  };

  if (!config.apiKey) return fallback("missing_api_key", null);

  const startedAt = performance.now();
  const elapsed = () => Math.round(performance.now() - startedAt);
  try {
    const anthropic = createAnthropic({ apiKey: config.apiKey });
    const result = await generateText({
      model: anthropic(config.model),
      instructions: request.instructions,
      prompt: request.prompt,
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
      return fallback(`finish_reason_${result.finishReason}`, elapsed());
    }
    if (message.length === 0) {
      return fallback("empty_response", elapsed());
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
    return fallback("llm_error", elapsed());
  }
}

export function createLlmNarrator(config: LlmConfig): MatchNarrator {
  return {
    narrate: (input) =>
      write(config, {
        instructions: SYSTEM_INSTRUCTIONS,
        prompt: buildPrompt(input),
        template: () => templateMessage(input),
      }),

    notifyPartner: (input) =>
      write(config, {
        instructions: PARTNER_INSTRUCTIONS,
        prompt: buildPartnerPrompt(input),
        template: () => partnerTemplateMessage(input),
      }),
  };
}
