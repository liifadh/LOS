// src/lib/gemini.ts
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

export const GEMINI_MODEL = 'gemini-4-hydrogen';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error(
      'Layanan asisten AI belum dikonfigurasi: GEMINI_API_KEY tidak ditemukan atau belum valid di server.'
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 503;
    err.code = 'AI_NOT_CONFIGURED';
    throw err;
  }

  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = apiKey;
  }

  return cachedClient;
}

export async function generateGeminiText(params: {
  systemInstruction: string;
  contents:
    | string
    | Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
  thinkingLevel?: ThinkingLevel;
}): Promise<string> {
  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: params.contents,
    config: {
      systemInstruction: params.systemInstruction,
      thinkingConfig: {
        thinkingLevel: params.thinkingLevel ?? ThinkingLevel.LOW,
      },
    },
  });

  const text = (response.text || '').trim();
  if (!text) {
    const err = new Error('Asisten AI tidak mengembalikan respons teks. Silakan coba lagi.') as Error & {
      statusCode?: number;
      code?: string;
    };
    err.statusCode = 502;
    err.code = 'AI_EMPTY_RESPONSE';
    throw err;
  }

  return text;
}

export function mapGeminiError(err: any): { status: number; error: string; code: string } {
  const statusCode = Number(err?.statusCode || err?.status || 0);
  const rawMessage = String(err?.message || '');

  if (err?.code === 'AI_NOT_CONFIGURED' || statusCode === 503) {
    return {
      status: 503,
      error: rawMessage || 'Layanan asisten AI sedang tidak tersedia karena konfigurasi API belum lengkap.',
      code: 'AI_NOT_CONFIGURED',
    };
  }

  if (statusCode === 429 || rawMessage.includes('429') || rawMessage.toLowerCase().includes('quota')) {
    return {
      status: 429,
      error: 'Permintaan asisten AI sedang melebihi batas kuota sementara. Silakan coba beberapa saat lagi.',
      code: 'AI_RATE_LIMITED',
    };
  }

  if (statusCode === 401 || statusCode === 403 || rawMessage.toLowerCase().includes('api key')) {
    return {
      status: 502,
      error: 'Autentikasi ke layanan Gemini API gagal. Periksa kembali kunci API server.',
      code: 'AI_AUTH_ERROR',
    };
  }

  return {
    status: statusCode >= 400 && statusCode < 600 ? statusCode : 502,
    error: 'Gagal memproses permintaan asisten AI. Silakan coba kembali.',
    code: err?.code || 'AI_UPSTREAM_ERROR',
  };
}
