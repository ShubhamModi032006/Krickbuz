import type { AppConfig } from '../config.js';

export interface LlmTextRequest {
  system: string;
  user: string;
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
}

export interface LlmToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmToolsRequest {
  system: string;
  user: string;
  tools: LlmToolDefinition[];
  timeoutMs: number;
}

export interface LlmToolCallResult {
  tool: string | null;
  args: unknown;
}

export interface LlmProvider {
  readonly name: string;
  text(req: LlmTextRequest): Promise<string>;
  tools(req: LlmToolsRequest): Promise<LlmToolCallResult>;
}

export class LlmError extends Error {
  constructor(
    public readonly code: 'LLM_UNAVAILABLE' | 'LLM_CIRCUIT_OPEN' | 'LLM_HTTP_ERROR' | 'LLM_TIMEOUT',
    message: string,
    public readonly statusCode?: number
  ) {
    super(message);
  }
}

export class NullProvider implements LlmProvider {
  readonly name = 'null';

  async text(): Promise<string> {
    throw new LlmError('LLM_UNAVAILABLE', 'LLM_UNAVAILABLE');
  }

  async tools(): Promise<LlmToolCallResult> {
    throw new LlmError('LLM_UNAVAILABLE', 'LLM_UNAVAILABLE');
  }
}

export class GroqProvider implements LlmProvider {
  readonly name = 'groq';

  constructor(
    private readonly apiKey: string,
    private readonly model: string
  ) {}

  async text(req: LlmTextRequest): Promise<string> {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          { role: 'system', content: req.system },
          { role: 'user', content: req.user },
        ],
        max_tokens: req.maxTokens,
        temperature: req.temperature,
      }),
      signal: AbortSignal.timeout(req.timeoutMs),
    });

    if (!res.ok) {
      throw new LlmError('LLM_HTTP_ERROR', `Groq HTTP ${res.status}`, res.status);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) {
      throw new LlmError('LLM_HTTP_ERROR', 'Groq returned empty content');
    }
    return content;
  }

  async tools(req: LlmToolsRequest): Promise<LlmToolCallResult> {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          { role: 'system', content: req.system },
          { role: 'user', content: req.user },
        ],
        tools: req.tools.map((t) => ({
          type: 'function',
          function: {
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          },
        })),
        tool_choice: 'auto',
        temperature: 0,
      }),
      signal: AbortSignal.timeout(req.timeoutMs),
    });

    if (!res.ok) {
      throw new LlmError('LLM_HTTP_ERROR', `Groq HTTP ${res.status}`, res.status);
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          tool_calls?: Array<{ function?: { name?: string; arguments?: string } }>;
        };
      }>;
    };

    const call = data.choices?.[0]?.message?.tool_calls?.[0]?.function;
    if (!call?.name) {
      return { tool: null, args: {} };
    }

    let args: unknown = {};
    if (call.arguments) {
      try {
        args = JSON.parse(call.arguments);
      } catch {
        args = {};
      }
    }
    return { tool: call.name, args };
  }
}

export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini';

  constructor(
    private readonly apiKey: string,
    private readonly model: string
  ) {}

  async text(req: LlmTextRequest): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: 'user', parts: [{ text: req.user }] }],
        generationConfig: {
          maxOutputTokens: req.maxTokens,
          temperature: req.temperature,
        },
      }),
      signal: AbortSignal.timeout(req.timeoutMs),
    });

    if (!res.ok) {
      throw new LlmError('LLM_HTTP_ERROR', `Gemini HTTP ${res.status}`, res.status);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const content = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!content) {
      throw new LlmError('LLM_HTTP_ERROR', 'Gemini returned empty content');
    }
    return content;
  }

  async tools(req: LlmToolsRequest): Promise<LlmToolCallResult> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: 'user', parts: [{ text: req.user }] }],
        tools: [
          {
            functionDeclarations: req.tools.map((t) => ({
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            })),
          },
        ],
        generationConfig: { temperature: 0 },
      }),
      signal: AbortSignal.timeout(req.timeoutMs),
    });

    if (!res.ok) {
      throw new LlmError('LLM_HTTP_ERROR', `Gemini HTTP ${res.status}`, res.status);
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ functionCall?: { name?: string; args?: unknown } }>;
        };
      }>;
    };

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const fnCall = parts.find((p) => p.functionCall)?.functionCall;
    if (!fnCall?.name) {
      return { tool: null, args: {} };
    }
    return { tool: fnCall.name, args: fnCall.args ?? {} };
  }
}

export interface CircuitBreakerOptions {
  failureThreshold?: number;
  openDurationMs?: number;
  now?: () => number;
}

export class CircuitBreakerProvider implements LlmProvider {
  readonly name: string;
  private readonly inner: LlmProvider;
  private readonly failureThreshold: number;
  private readonly openDurationMs: number;
  private readonly now: () => number;

  private consecutiveFailures = 0;
  private state: 'closed' | 'open' | 'half-open' = 'closed';
  private openedAt = 0;

  constructor(inner: LlmProvider, options: CircuitBreakerOptions = {}) {
    this.inner = inner;
    this.name = inner.name;
    this.failureThreshold = options.failureThreshold ?? 3;
    this.openDurationMs = options.openDurationMs ?? 30000;
    this.now = options.now ?? (() => Date.now());
  }

  getState(): 'closed' | 'open' | 'half-open' {
    if (this.state === 'open' && this.now() - this.openedAt >= this.openDurationMs) {
      return 'half-open';
    }
    return this.state;
  }

  private beforeCall(): void {
    const current = this.getState();
    if (current === 'open') {
      throw new LlmError('LLM_CIRCUIT_OPEN', `Circuit open for provider ${this.name}`);
    }
    if (current === 'half-open') {
      this.state = 'half-open';
    }
  }

  private onSuccess(): void {
    this.consecutiveFailures = 0;
    this.state = 'closed';
  }

  private onFailure(err: unknown): void {
    // NullProvider missing-key errors still count or trip immediately, which is fine
    this.consecutiveFailures += 1;
    if (this.state === 'half-open' || this.consecutiveFailures >= this.failureThreshold) {
      this.state = 'open';
      this.openedAt = this.now();
    }
    void err;
  }

  async text(req: LlmTextRequest): Promise<string> {
    this.beforeCall();
    try {
      const result = await this.inner.text(req);
      this.onSuccess();
      return result;
    } catch (err) {
      this.onFailure(err);
      throw err;
    }
  }

  async tools(req: LlmToolsRequest): Promise<LlmToolCallResult> {
    this.beforeCall();
    try {
      const result = await this.inner.tools(req);
      this.onSuccess();
      return result;
    } catch (err) {
      this.onFailure(err);
      throw err;
    }
  }
}

export interface FakeLlmScript {
  textHandler?: (req: LlmTextRequest) => string | Promise<string>;
  toolsHandler?: (req: LlmToolsRequest) => LlmToolCallResult | Promise<LlmToolCallResult>;
  delayMs?: number;
  failWith?: Error | null;
}

export class FakeLlmProvider implements LlmProvider {
  readonly name = 'fake';
  public textCalls = 0;
  public toolsCalls = 0;
  private script: FakeLlmScript;

  constructor(script: FakeLlmScript = {}) {
    this.script = script;
  }

  setScript(script: FakeLlmScript): void {
    this.script = script;
  }

  private async simulateLatency(timeoutMs: number): Promise<void> {
    const delay = this.script.delayMs ?? 0;
    if (delay <= 0) {
      return;
    }
    if (delay > timeoutMs) {
      await new Promise((r) => setTimeout(r, timeoutMs));
      throw new LlmError('LLM_TIMEOUT', `Timed out after ${timeoutMs}ms`);
    }
    await new Promise((r) => setTimeout(r, delay));
  }

  async text(req: LlmTextRequest): Promise<string> {
    this.textCalls += 1;
    await this.simulateLatency(req.timeoutMs);
    if (this.script.failWith) {
      throw this.script.failWith;
    }
    if (this.script.textHandler) {
      return this.script.textHandler(req);
    }
    return 'OK';
  }

  async tools(req: LlmToolsRequest): Promise<LlmToolCallResult> {
    this.toolsCalls += 1;
    await this.simulateLatency(req.timeoutMs);
    if (this.script.failWith) {
      throw this.script.failWith;
    }
    if (this.script.toolsHandler) {
      return this.script.toolsHandler(req);
    }
    return { tool: null, args: {} };
  }
}

export interface LlmRegistry {
  commentary: LlmProvider;
  moderation: LlmProvider;
  ask: LlmProvider;
}

function buildProvider(kind: 'groq' | 'gemini' | 'null', config: AppConfig): LlmProvider {
  if (kind === 'groq' && config.GROQ_API_KEY) {
    return new GroqProvider(config.GROQ_API_KEY, config.GROQ_MODEL);
  }
  if (kind === 'gemini' && config.GEMINI_API_KEY) {
    return new GeminiProvider(config.GEMINI_API_KEY, config.GEMINI_MODEL);
  }
  return new NullProvider();
}

export function createLlmRegistry(config: AppConfig): LlmRegistry {
  const cache = new Map<string, LlmProvider>();
  const getWrapped = (kind: 'groq' | 'gemini' | 'null'): LlmProvider => {
    const existing = cache.get(kind);
    if (existing) {
      return existing;
    }
    const wrapped = new CircuitBreakerProvider(buildProvider(kind, config));
    cache.set(kind, wrapped);
    return wrapped;
  };

  return {
    commentary: getWrapped(config.LLM_COMMENTARY_PROVIDER),
    moderation: getWrapped(config.LLM_MODERATION_PROVIDER),
    ask: getWrapped(config.LLM_ASK_PROVIDER),
  };
}
