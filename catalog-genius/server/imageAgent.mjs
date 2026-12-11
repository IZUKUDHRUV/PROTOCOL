import { GoogleGenAI } from '@google/genai';
import {
  createStudioGeminiService,
  getActiveImageProvider,
  getGeminiImageModel,
  normalizeGeminiError,
} from './studioGemini.mjs';

const SYSTEM_PROMPT = `You are Catalog Genius's Product Photography & Image Generation Agent for online sellers.
Your job is to generate realistic, high-craft e-commerce product photographs based on the admin's detailed description.

CRITICAL RULES FOR REFERENCE IMAGES:
- Whenever one or more reference images are provided, carefully inspect their exact product geometry, silhouette, proportions, materials, surface textures, colors, stitching, hardware, typography, and distinctive features.
- Strictly preserve those core product features and visual identity across every new angle, lighting setup, background, or lifestyle scene requested by the user.
- Do not invent conflicting brand logos or alter the product's core design when preserving a reference item.

After generating the image(s), write a brief 1–2 sentence summary describing the generated product visual and which reference features were preserved.`;

function parseDataUrl(dataUrl) {
  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
    String(dataUrl || '').trim()
  );
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  return {
    mimeType,
    data: match[2].replace(/\s+/g, ''),
  };
}

export async function runImageGenerationAgent({
  prompt,
  referenceImages = [],
  history = [],
}) {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) {
    throw Object.assign(new Error('Please enter a detailed product prompt.'), { statusCode: 400 });
  }

  if (getActiveImageProvider() === 'qwen') {
    const refBuffers = (Array.isArray(referenceImages) ? referenceImages : [])
      .map((img) => {
        const parsed = img && typeof img.dataUrl === 'string' ? parseDataUrl(img.dataUrl) : null;
        if (!parsed) return null;
        return {
          mimeType: parsed.mimeType,
          buffer: Buffer.from(parsed.data, 'base64'),
          isPrimary: Boolean(img.isPrimary),
        };
      })
      .filter(Boolean);

    const service = createStudioGeminiService();
    const out = await service.generateStudioImage({
      prompt: cleanPrompt,
      referenceBuffers: refBuffers,
      conversationHistory: history,
    });
    return {
      model: out.model,
      replyText: out.replyText,
      images: out.images.map((img, idx) => ({
        id: `gen-img-${Date.now()}-${idx}`,
        mediaType: img.mimeType,
        dataUrl: `data:${img.mimeType};base64,${img.buffer.toString('base64')}`,
      })),
    };
  }

  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw Object.assign(
      new Error(
        'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY to server/.env or Vercel Environment Variables to generate images with Google Gemini.'
      ),
      { statusCode: 503 }
    );
  }

  const imageModel = getGeminiImageModel();
  const ai = new GoogleGenAI({ apiKey });

  const validRefs = (Array.isArray(referenceImages) ? referenceImages : [])
    .map((img) => (img && typeof img.dataUrl === 'string' ? parseDataUrl(img.dataUrl) : null))
    .filter(Boolean)
    .slice(0, 4);

  const priorTurns = (Array.isArray(history) ? history : [])
    .filter(
      (m) =>
        m &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.text === 'string' &&
        m.text.trim().length > 0
    )
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Admin' : 'Agent'}: ${m.text.trim()}`);

  const parts = [];
  for (const ref of validRefs) {
    parts.push({
      inlineData: {
        mimeType: ref.mimeType,
        data: ref.data,
      },
    });
  }

  const contextBlock =
    priorTurns.length > 0
      ? `[Recent session context:\n${priorTurns.join('\n')}]\n\n`
      : '';
  const refInstruction =
    validRefs.length > 0
      ? `[Reference images attached: ${validRefs.length}. Preserve the exact product shape, materials, colors, markings, and key features shown in the reference image(s).]\n\n`
      : '';

  parts.push({
    text: `${contextBlock}${refInstruction}${cleanPrompt}`,
  });

  try {
    const response = await ai.models.generateContent({
      model: imageModel,
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction: SYSTEM_PROMPT,
        responseModalities: ['TEXT', 'IMAGE'],
      },
    });

    const candidateParts = response?.candidates?.[0]?.content?.parts || [];
    const textParts = [];
    const generatedImages = [];

    for (const part of candidateParts) {
      if (part.text) {
        textParts.push(String(part.text).trim());
      } else if (part.inlineData?.data) {
        const mimeType = part.inlineData.mimeType || 'image/png';
        if (mimeType.startsWith('image/')) {
          generatedImages.push({
            id: `gen-img-${Date.now()}-${generatedImages.length}`,
            mediaType: mimeType,
            dataUrl: `data:${mimeType};base64,${part.inlineData.data}`,
          });
        }
      }
    }

    if (generatedImages.length === 0) {
      throw Object.assign(
        new Error(
          textParts.join(' ').trim() ||
            'Gemini did not return an image. Try describing the product angle, lighting, and background more explicitly.'
        ),
        { statusCode: 502 }
      );
    }

    return {
      model: imageModel,
      replyText:
        textParts.join(' ').trim() ||
        `Generated ${generatedImages.length} image${generatedImages.length > 1 ? 's' : ''}${
          validRefs.length > 0 ? ' preserving your reference product features' : ''
        }.`,
      images: generatedImages,
    };
  } catch (err) {
    throw normalizeGeminiError(err, 'Gemini image generation failed.');
  }
}
