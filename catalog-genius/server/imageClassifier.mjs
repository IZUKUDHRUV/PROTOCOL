import { GoogleGenAI } from '@google/genai';
import { getGeminiTextModel } from './studioGemini.mjs';

const AI_NAME_PATTERN =
  /(ai[-_ ]?gen|generated|midjourney|mj[-_]|dall[-_]?e|chatgpt|gpt[-_]?image|gemini|imagen|flux|sdxl|stable[-_ ]?diffusion|firefly|leonardo|ideogram|synthetic)/i;

function heuristicClassify(fileName, dataUrl) {
  if (AI_NAME_PATTERN.test(String(fileName || ''))) {
    return {
      originType: 'ai-generated',
      confidence: 'High',
      reason: `Filename "${fileName}" contains AI-generation indicators.`,
      method: 'metadata-heuristic',
    };
  }
  if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/svg+xml')) {
    return {
      originType: 'original',
      confidence: 'Medium',
      reason: 'Vector studio illustration (not a synthetic AI photograph).',
      method: 'metadata-heuristic',
    };
  }
  return {
    originType: 'original',
    confidence: 'Medium',
    reason: 'No AI-generator filename signatures detected.',
    method: 'metadata-heuristic',
  };
}

export async function classifyImageOrigin({ dataUrl, fileName = '' }) {
  if (!dataUrl || typeof dataUrl !== 'string') {
    throw Object.assign(new Error('Image dataUrl is required.'), { statusCode: 400 });
  }

  const fallback = heuristicClassify(fileName, dataUrl);
  const rasterMatch = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
    dataUrl.trim()
  );
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();

  if (!rasterMatch || !apiKey) {
    return fallback;
  }

  const mimeType =
    rasterMatch[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : rasterMatch[1].toLowerCase();
  const base64Data = rasterMatch[2].replace(/\s+/g, '');
  const textModel = getGeminiTextModel();

  try {
    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model: textModel,
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
            {
              text: `Filename: "${fileName || 'uploaded-image'}". Classify as "ai-generated" or "original" in JSON.`,
            },
          ],
        },
      ],
      config: {
        systemInstruction: `You are an image forensics classifier for an online marketplace.
Analyze the product photo and classify whether it looks "ai-generated" (synthetic studio renders, unnaturally smooth lighting/textures, distorted text/labels, typical generative AI artifacts) or "original" (real camera photograph or genuine product flat-lay).
Respond ONLY with strict JSON in this exact format:
{"originType":"ai-generated"|"original","confidence":"High"|"Medium"|"Low","reason":"one concise sentence"}`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'object',
          properties: {
            originType: { type: 'string' },
            confidence: { type: 'string' },
            reason: { type: 'string' },
          },
          required: ['originType', 'confidence', 'reason'],
        },
      },
    });

    const raw = String(result.text || '').trim();
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      const originType =
        parsed.originType === 'ai-generated' ? 'ai-generated' : 'original';
      return {
        originType,
        confidence: String(parsed.confidence || 'Medium'),
        reason: String(parsed.reason || fallback.reason),
        method: 'gemini-vision',
      };
    }
  } catch {
    // Gracefully fall back to metadata heuristic if direct Gemini call is unavailable
  }

  return fallback;
}
