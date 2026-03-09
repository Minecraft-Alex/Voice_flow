import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  // Server
  PORT: z.string().default('3000'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  // OpenAI
  OPENAI_API_KEY: z.string().min(1, 'OPENAI_API_KEY is required'),
  OPENAI_MODEL: z.string().default('gpt-4o'),
  OPENAI_FALLBACK_MODEL: z.string().default('gpt-4o-mini'),
  OPENAI_TEMPERATURE: z.coerce.number().min(0).max(2).default(0.5),
  OPENAI_MAX_TOKENS: z.coerce.number().positive().default(300),

  // Deepgram
  DEEPGRAM_API_KEY: z.string().min(1, 'DEEPGRAM_API_KEY is required'),
  DEEPGRAM_MODEL: z.string().default('nova-2'),
  DEEPGRAM_LANGUAGE: z.string().default('en'),
  DEEPGRAM_ENDPOINTING_MS: z.coerce.number().default(400),
  DEEPGRAM_STT_CONFIDENCE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.75),

  // ElevenLabs
  ELEVENLABS_API_KEY: z.string().min(1, 'ELEVENLABS_API_KEY is required'),
  ELEVENLABS_VOICE_ID: z.string().default('21m00Tcm4TlvDq8ikWAM'),
  ELEVENLABS_MODEL: z.string().default('eleven_turbo_v2_5'),
  ELEVENLABS_STABILITY: z.coerce.number().min(0).max(1).default(0.5),
  ELEVENLABS_SIMILARITY_BOOST: z.coerce.number().min(0).max(1).default(0.75),

  // Vapi / Retell (optional)
  VAPI_API_KEY: z.string().optional(),
  RETELL_API_KEY: z.string().optional(),

  // Redis
  REDIS_URL: z.string().default('redis://localhost:6379'),
  REDIS_SESSION_TTL_SECONDS: z.coerce.number().default(3600),

  // Analytics
  ANALYTICS_LOG_DIR: z.string().default('./logs'),
  ANALYTICS_ENABLE_FILE_LOG: z.string().default('true'),

  // Voice Experience
  MAX_RESPONSE_WORDS: z.coerce.number().default(60),
  SILENCE_TIMEOUT_MS: z.coerce.number().default(5000),
  BARGE_IN_AMPLITUDE_THRESHOLD: z.coerce.number().default(0.02),
  MAX_FALLBACK_ATTEMPTS: z.coerce.number().default(3),

  // Persona
  AGENT_NAME: z.string().default('Aria'),
  COMPANY_NAME: z.string().default('Acme Corp'),
  AGENT_ROLE: z.string().default('customer support agent'),

  // Feature flags
  ENABLE_TOOL_CALLING: z.string().default('true'),
  ENABLE_STREAMING_TTS: z.string().default('true'),
  ENABLE_ANALYTICS: z.string().default('true'),
  ENABLE_REDIS: z.string().default('true'),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌  Invalid environment configuration:');
  parsed.error.errors.forEach(err => {
    console.error(`   ${err.path.join('.')}: ${err.message}`);
  });
  process.exit(1);
}

const env = parsed.data;

/**
 * Typed application config — import this everywhere instead of process.env
 */
export const config = {
  port: Number(env.PORT),
  nodeEnv: env.NODE_ENV,
  isDev: env.NODE_ENV === 'development',

  openai: {
    apiKey: env.OPENAI_API_KEY,
    model: env.OPENAI_MODEL,
    fallbackModel: env.OPENAI_FALLBACK_MODEL,
    temperature: env.OPENAI_TEMPERATURE,
    maxTokens: env.OPENAI_MAX_TOKENS,
  },

  deepgram: {
    apiKey: env.DEEPGRAM_API_KEY,
    model: env.DEEPGRAM_MODEL,
    language: env.DEEPGRAM_LANGUAGE,
    endpointingMs: env.DEEPGRAM_ENDPOINTING_MS,
    confidenceThreshold: env.DEEPGRAM_STT_CONFIDENCE_THRESHOLD,
  },

  elevenlabs: {
    apiKey: env.ELEVENLABS_API_KEY,
    voiceId: env.ELEVENLABS_VOICE_ID,
    model: env.ELEVENLABS_MODEL,
    stability: env.ELEVENLABS_STABILITY,
    similarityBoost: env.ELEVENLABS_SIMILARITY_BOOST,
  },

  vapi: { apiKey: env.VAPI_API_KEY },
  retell: { apiKey: env.RETELL_API_KEY },

  redis: {
    url: env.REDIS_URL,
    ttl: env.REDIS_SESSION_TTL_SECONDS,
  },

  analytics: {
    logDir: env.ANALYTICS_LOG_DIR,
    enableFileLog: env.ANALYTICS_ENABLE_FILE_LOG === 'true',
  },

  voice: {
    maxResponseWords: env.MAX_RESPONSE_WORDS,
    silenceTimeoutMs: env.SILENCE_TIMEOUT_MS,
    bargeInAmplitudeThreshold: env.BARGE_IN_AMPLITUDE_THRESHOLD,
    maxFallbackAttempts: env.MAX_FALLBACK_ATTEMPTS,
  },

  persona: {
    agentName: env.AGENT_NAME,
    companyName: env.COMPANY_NAME,
    agentRole: env.AGENT_ROLE,
  },

  features: {
    toolCalling: env.ENABLE_TOOL_CALLING === 'true',
    streamingTTS: env.ENABLE_STREAMING_TTS === 'true',
    analytics: env.ENABLE_ANALYTICS === 'true',
    redis: env.ENABLE_REDIS === 'true',
  },
};

export default config;
