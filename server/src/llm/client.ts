import type { AppConfig } from '../config.js';
import { logger } from '../logger.js';

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmClient {
  isConfigured(): boolean;
  isHosted(): boolean;
  getProviderInfo(): { provider: string | null; model: string | null };
  complete(messages: LlmMessage[], options?: { consent?: boolean; maxTokens?: number }): Promise<string | null>;
}

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';

export function createLlmClient(config: AppConfig): LlmClient {
  const apiKey = config.groqApiKey;
  const model = config.groqModel || 'openai/gpt-oss-120b';
  const configured = Boolean(apiKey);

  return {
    isConfigured() {
      return configured;
    },
    isHosted() {
      return true;
    },
    getProviderInfo() {
      return {
        provider: 'groq',
        model: configured ? model : null,
      };
    },
    async complete(messages, options) {
      if (!configured) return null;
      if (!options?.consent) {
        logger.info('Skipping Groq API call because user consent is not granted');
        return null;
      }

      const isReasoningModel = model.includes('gpt-oss');
      const maxTokens = isReasoningModel
        ? Math.max(options?.maxTokens ?? 1024, 1024)
        : options?.maxTokens ?? 600;

      const payload: Record<string, unknown> = {
        model,
        messages,
        temperature: 0.65,
        max_tokens: maxTokens,
      };
      if (isReasoningModel) {
        payload.reasoning_effort = 'low';
      }

      try {
        const res = await fetch(GROQ_API_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          logger.warn({ status: res.status, model, errText: errText.slice(0, 300) }, 'Groq API request failed');
          return null;
        }

        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content?.trim();
        return content && content.length > 0 ? content : null;
      } catch (err) {
        logger.warn({ err }, 'Groq API request threw an error; falling back to template');
        return null;
      }
    },
  };
}
