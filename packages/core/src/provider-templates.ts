import type { ProviderPresetInput } from "./provider-types.js";

export interface ProviderTemplate extends ProviderPresetInput {
  readonly templateId: string;
  readonly description: string;
}

export function defaultProviderTemplates(): readonly ProviderTemplate[] {
  return [
    chatProviderTemplate({
      templateId: "openai-gpt",
      kind: "openai",
      displayName: "OpenAI GPT",
      description: "Official OpenAI endpoint using the built-in OpenAI provider.",
      providerId: "openai",
      model: "gpt-5.5",
      api: "openai-completions",
      baseUrl: "https://api.openai.com/v1",
      apiKeyRef: "env:OPENAI_API_KEY",
    }),
    transcriptionProviderTemplate({
      templateId: "openai-whisper",
      kind: "openai",
      displayName: "OpenAI Whisper",
      description: "OpenAI-compatible speech-to-text endpoint for Desktop dictation. The provider model is used with /audio/transcriptions.",
      providerId: "openai-whisper",
      model: "whisper-1",
      baseUrl: "https://api.openai.com/v1",
      apiKeyRef: "env:OPENAI_API_KEY",
    }),
    chatProviderTemplate({
      templateId: "openai-responses-web-search",
      kind: "openai",
      displayName: "OpenAI Responses + Web Search",
      description: "Official OpenAI Responses API endpoint with hosted web_search capability. Uses the provider key configured in Ling model settings.",
      providerId: "openai",
      model: "gpt-5.5",
      api: "openai-responses",
      baseUrl: "https://api.openai.com/v1",
      apiKeyRef: "env:OPENAI_API_KEY",
      capabilities: ["chat", "tool_call", "reasoning", "web_search"],
    }),
    chatProviderTemplate({
      templateId: "openai-codex-responses",
      kind: "openai",
      displayName: "OpenAI Codex Responses",
      description: "OpenAI Codex/ChatGPT Responses transport with WebSocket-to-SSE fallback. Requires a Codex/ChatGPT-compatible bearer, not a standard OpenAI platform API key.",
      providerId: "openai-codex",
      model: "gpt-5.5-codex",
      api: "openai-codex-responses",
      providerTransport: "auto",
      baseUrl: "https://chatgpt.com/backend-api",
      apiKeyRef: "env:OPENAI_CODEX_API_KEY",
    }),
    chatProviderTemplate({
      templateId: "xai-grok-web-search",
      kind: "openai-compatible",
      displayName: "Grok Responses + Web Search",
      description: "xAI/Grok endpoint using the Responses-compatible web_search tool. Uses the provider key configured in Ling model settings.",
      providerId: "xai",
      model: "grok-4.3",
      api: "openai-responses",
      baseUrl: "https://api.x.ai/v1",
      apiKeyRef: "env:XAI_API_KEY",
      compat: { webSearch: { protocol: "responses-web-search" } },
      capabilities: ["chat", "tool_call", "reasoning", "web_search"],
    }),
    chatProviderTemplate({
      templateId: "google-gemini-web-search",
      kind: "google",
      displayName: "Gemini + Google Search",
      description: "Google Gemini endpoint using Google Search grounding through the Gemini API. Uses the provider key configured in Ling model settings.",
      providerId: "google-gemini",
      model: "gemini-3.5-flash",
      api: "google-generative-ai",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      apiKeyRef: "env:GEMINI_API_KEY",
      compat: { webSearch: { protocol: "google-interactions-search" } },
      capabilities: ["chat", "tool_call", "vision", "web_search"],
    }),
    chatProviderTemplate({
      templateId: "anthropic-claude",
      kind: "anthropic",
      displayName: "Claude",
      description: "Official Anthropic Messages API endpoint.",
      providerId: "anthropic",
      model: "claude-sonnet-4-5",
      api: "anthropic-messages",
      baseUrl: "https://api.anthropic.com/v1",
      apiKeyRef: "env:ANTHROPIC_API_KEY",
    }),
    chatProviderTemplate({
      templateId: "telnyx",
      kind: "openai-compatible",
      displayName: "Telnyx",
      description: "Telnyx Inference OpenAI-compatible chat endpoint for hosted open models.",
      providerId: "telnyx",
      model: "deepseek-ai/DeepSeek-V4.1-Flash-1017",
      api: "openai-completions",
      baseUrl: "https://api.telnyx.com/v2/ai/openai",
      apiKeyRef: "env:TELNYX_API_KEY",
      capabilities: ["chat", "tool_call"],
    }),
    chatProviderTemplate({
      templateId: "aiapi-network",
      kind: "openai-compatible",
      displayName: "AI API (aiapi.network)",
      description: "AI API (aiapi.network) OpenAI-compatible chat endpoint for models from several labs.",
      providerId: "aiapi-network",
      model: "gpt-6.1-terra",
      api: "openai-completions",
      baseUrl: "https://api.aiapi.network/v1",
      apiKeyRef: "env:AIAPI_NETWORK_API_KEY",
      capabilities: ["chat", "tool_call"],
    }),
    chatProviderTemplate({
      templateId: "local-openai-compatible-relay",
      kind: "openai-compatible",
      displayName: "Local OpenAI-Compatible Relay",
      description: "Local relay, One API, New API, LiteLLM, OpenRouter-style gateways, or private compatible gateways.",
      providerId: "local-relay",
      model: "dpv4",
      api: "openai-completions",
      baseUrl: "http://127.0.0.1:8317/v1",
      apiKeyRef: "env:LOCAL_RELAY_API_KEY",
    }),
    chatProviderTemplate({
      templateId: "doubao-ark",
      kind: "doubao",
      displayName: "Doubao Ark",
      description: "Volcengine Ark OpenAI-compatible chat endpoint for Doubao models.",
      providerId: "doubao",
      model: "doubao-seed-2-0-lite-260215",
      api: "openai-completions",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      apiKeyRef: "env:ARK_API_KEY",
    }),
    chatProviderTemplate({
      templateId: "deepseek-dpv4",
      kind: "deepseek",
      displayName: "DeepSeek V4",
      description: "DeepSeek OpenAI-compatible chat endpoint.",
      providerId: "deepseek",
      model: "deepseek-v4-pro",
      api: "openai-completions",
      baseUrl: "https://api.deepseek.com",
      apiKeyRef: "env:DEEPSEEK_API_KEY",
    }),
    chatProviderTemplate({
      templateId: "minimax-chat",
      kind: "minimax",
      displayName: "MiniMax",
      description: "MiniMax OpenAI-compatible chat endpoint.",
      providerId: "minimax",
      model: "MiniMax-M2.7",
      api: "openai-completions",
      baseUrl: "https://api.minimax.io/v1",
      apiKeyRef: "env:MINIMAX_API_KEY",
    }),
    chatProviderTemplate({
      templateId: "glm-zhipu",
      kind: "glm",
      displayName: "GLM Zhipu",
      description: "Zhipu GLM OpenAI-compatible chat endpoint.",
      providerId: "glm",
      model: "glm-5.1",
      api: "openai-completions",
      baseUrl: "https://open.bigmodel.cn/api/paas/v4",
      apiKeyRef: "env:ZHIPU_API_KEY",
    }),
    domesticOpenAICompatibleProviderTemplate({
      templateId: "alibaba-bailian-qwen",
      displayName: "Alibaba Bailian Qwen",
      description: "Alibaba Cloud Model Studio Bailian OpenAI-compatible chat endpoint for Qwen models.",
      providerId: "alibaba-bailian",
      model: "qwen-plus",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      apiKeyRef: "env:DASHSCOPE_API_KEY",
    }),
    domesticOpenAICompatibleProviderTemplate({
      templateId: "moonshot-kimi",
      displayName: "Moonshot Kimi",
      description: "Moonshot Kimi OpenAI-compatible chat endpoint.",
      providerId: "moonshot",
      model: "kimi-k2-0711-preview",
      baseUrl: "https://api.moonshot.cn/v1",
      apiKeyRef: "env:MOONSHOT_API_KEY",
    }),
    domesticOpenAICompatibleProviderTemplate({
      templateId: "baidu-qianfan-ernie",
      displayName: "Baidu Qianfan ERNIE",
      description: "Baidu Qianfan OpenAI-compatible chat endpoint for ERNIE models.",
      providerId: "baidu-qianfan",
      model: "ernie-4.5-turbo-128k",
      baseUrl: "https://qianfan.baidubce.com/v2",
      apiKeyRef: "env:QIANFAN_API_KEY",
    }),
    domesticOpenAICompatibleProviderTemplate({
      templateId: "tencent-hunyuan",
      displayName: "Tencent Hunyuan",
      description: "Tencent Hunyuan OpenAI-compatible chat endpoint.",
      providerId: "tencent-hunyuan",
      model: "hunyuan-turbos-latest",
      baseUrl: "https://api.hunyuan.cloud.tencent.com/v1",
      apiKeyRef: "env:HUNYUAN_API_KEY",
    }),
    domesticOpenAICompatibleProviderTemplate({
      templateId: "siliconflow",
      displayName: "SiliconFlow",
      description: "SiliconFlow OpenAI-compatible chat endpoint for hosted open models.",
      providerId: "siliconflow",
      model: "Qwen/Qwen3-235B-A22B",
      baseUrl: "https://api.siliconflow.cn/v1",
      apiKeyRef: "env:SILICONFLOW_API_KEY",
    }),
    domesticOpenAICompatibleProviderTemplate({
      templateId: "stepfun",
      displayName: "StepFun",
      description: "StepFun OpenAI-compatible chat endpoint.",
      providerId: "stepfun",
      model: "step-2-mini",
      baseUrl: "https://api.stepfun.com/v1",
      apiKeyRef: "env:STEPFUN_API_KEY",
    }),
    domesticOpenAICompatibleProviderTemplate({
      templateId: "baichuan-ai",
      displayName: "Baichuan AI",
      description: "Baichuan AI OpenAI-compatible chat endpoint.",
      providerId: "baichuan",
      model: "Baichuan4-Turbo",
      baseUrl: "https://api.baichuan-ai.com/v1",
      apiKeyRef: "env:BAICHUAN_API_KEY",
    }),
    domesticOpenAICompatibleProviderTemplate({
      templateId: "01ai-yi",
      displayName: "01.AI Yi",
      description: "01.AI Yi OpenAI-compatible chat endpoint.",
      providerId: "01ai",
      model: "yi-lightning",
      baseUrl: "https://api.lingyiwanwu.com/v1",
      apiKeyRef: "env:YI_API_KEY",
    }),
    mediaProviderTemplate({
      templateId: "seedream-image",
      kind: "seedream",
      displayName: "Seedream Image",
      description: "Seedream supplier template for image generation and editing capability.",
      providerId: "seedream",
      model: "doubao-seedream-5-0-260128",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      apiKeyRef: "env:SEEDREAM_API_KEY",
      capabilities: ["image_generate", "image_edit"],
    }),
    mediaProviderTemplate({
      templateId: "jimeng-image",
      kind: "jimeng",
      displayName: "Jimeng Image",
      description: "Jimeng supplier template for image generation and editing capability.",
      providerId: "jimeng",
      model: "jimeng-image",
      baseUrl: "https://visual.volcengineapi.com",
      apiKeyRef: "env:JIMENG_API_KEY",
      capabilities: ["image_generate", "image_edit"],
    }),
    mediaProviderTemplate({
      templateId: "seedance-video",
      kind: "seedance",
      displayName: "Seedance Video",
      description: "Seedance supplier template for video generation capability.",
      providerId: "seedance",
      model: "seedance",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      apiKeyRef: "env:SEEDANCE_API_KEY",
      capabilities: ["video_generate"],
    }),
  ];
}

function chatProviderTemplate(input: {
  readonly templateId: string;
  readonly kind: ProviderPresetInput["kind"];
  readonly displayName: string;
  readonly description: string;
  readonly providerId: string;
  readonly model: string;
  readonly api: ProviderPresetInput["api"];
  readonly providerTransport?: ProviderPresetInput["providerTransport"];
  readonly baseUrl?: string;
  readonly apiKeyRef: string;
  readonly compat?: ProviderPresetInput["compat"];
  readonly capabilities?: ProviderPresetInput["capabilities"];
  readonly reasoning?: ProviderPresetInput["reasoning"];
  readonly thinkingModes?: ProviderPresetInput["thinkingModes"];
}): ProviderTemplate {
  const capabilities = input.capabilities ?? ["chat", "tool_call", "reasoning"];
  const reasoning = input.reasoning ?? capabilities.includes("reasoning");
  return {
    ...input,
    capabilities,
    input: ["text"],
    enabled: false,
    authHeader: true,
    reasoning,
    thinkingModes: input.thinkingModes ?? (reasoning ? ["off", "minimal", "low", "medium", "high", "xhigh"] : []),
    compat: input.compat ?? {},
    contextWindow: 128000,
    maxTokens: 16384,
  };
}

function domesticOpenAICompatibleProviderTemplate(input: {
  readonly templateId: string;
  readonly displayName: string;
  readonly description: string;
  readonly providerId: string;
  readonly model: string;
  readonly baseUrl: string;
  readonly apiKeyRef: string;
}): ProviderTemplate {
  return chatProviderTemplate({
    ...input,
    kind: "openai-compatible",
    api: "openai-completions",
    capabilities: ["chat", "tool_call"],
    reasoning: false,
    thinkingModes: [],
  });
}

function mediaProviderTemplate(input: {
  readonly templateId: string;
  readonly kind: ProviderPresetInput["kind"];
  readonly displayName: string;
  readonly description: string;
  readonly providerId: string;
  readonly model: string;
  readonly baseUrl?: string;
  readonly apiKeyRef: string;
  readonly capabilities: ProviderPresetInput["capabilities"];
}): ProviderTemplate {
  return {
    kind: input.kind,
    templateId: input.templateId,
    displayName: input.displayName,
    description: input.description,
    providerId: input.providerId,
    model: input.model,
    baseUrl: input.baseUrl,
    api: "media-job",
    apiKeyRef: input.apiKeyRef,
    compat: input.kind === "seedream" ? { mediaVendorTransport: { mode: "live" } } : {},
    capabilities: input.capabilities,
    input: ["text", "image"],
    enabled: false,
  };
}

function transcriptionProviderTemplate(input: {
  readonly templateId: string;
  readonly kind: ProviderPresetInput["kind"];
  readonly displayName: string;
  readonly description: string;
  readonly providerId: string;
  readonly model: string;
  readonly baseUrl: string;
  readonly apiKeyRef: string;
}): ProviderTemplate {
  return {
    ...input,
    api: "openai-completions",
    capabilities: ["asr"],
    input: ["text"],
    enabled: true,
    authHeader: true,
    reasoning: false,
    thinkingModes: [],
    compat: {},
  };
}
