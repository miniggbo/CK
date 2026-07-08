import * as customOpenAICompatibleProvider from './customOpenAICompatibleProvider.js';
import * as deepseekProvider from './deepseekProvider.js';
import * as kimiProvider from './kimiProvider.js';
import * as minimaxProvider from './minimaxProvider.js';
import * as openaiProvider from './openaiProvider.js';
import * as qwenProvider from './qwenProvider.js';

const PROVIDERS = {
  openai: openaiProvider,
  deepseek: deepseekProvider,
  qwen: qwenProvider,
  kimi: kimiProvider,
  minimax: minimaxProvider,
  mimo: customOpenAICompatibleProvider,
  'openai-compatible': customOpenAICompatibleProvider,
  custom: customOpenAICompatibleProvider
};

export function getAiProvider(providerName = '') {
  const key = String(providerName).trim().toLowerCase();
  return PROVIDERS[key] || customOpenAICompatibleProvider;
}
