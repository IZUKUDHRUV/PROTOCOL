import { generateText } from 'ai';

const DEFAULT_IMAGE_MODEL = process.env.AI_GATEWAY_IMAGE_MODEL || 'google/gemini-3.1-flash-image';

const SYSTEM_PROMPT = `You are Catalog Genius's Product Photography & Image Generation Agent for online sellers.
Your job is to generate realistic, high-craft e-commerce product photographs based on the admin's detailed description.

CRITICAL RULES FOR REFERENCE IMAGES:
- Whenever one or more reference images are provided, carefully inspect their exact product geometry, silhouette, proportions, materials, surface textures, colors, stitching, hardware, typography, and distinctive features.
- Strictly preserve those core product features and visual identity across every new angle, lighting setup, background, or lifestyle scene requested by the user.
- Do not invent conflicting brand logos or alter the product's core design when preserving a reference item.

After generating the image(s), write a brief 1–2 sentence summary describing the generated product visual and which reference features were preserved.`;

export async function runImageGenerationAgent({
  prompt,
  referenceImages = [],
  history = [],
  oidcHeaderToken,
}) {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) {
    throw Object.assign(new Error('Please enter a detailed product prompt.'), { statusCode: 400 });
  }

  if (oidcHeaderToken && !process.env.VERCEL_OIDC_TOKEN) {
    process.env.VERCEL_OIDC_TOKEN = String(oidcHeaderToken);
  }

  const validRefs = (Array.isArray(referenceImages) ? referenceImages : [])
    .filter(
      (img) =>
        img &&
        typeof img.dataUrl === 'string' &&
        /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(img.dataUrl)
    )
    .slice(0, 4);

  const priorMessages = (Array.isArray(history) ? history : [])
    .filter(
      (m) =>
        m &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.text === 'string' &&
        m.text.trim().length > 0
    )
    .slice(-6)
    .map((m) => ({
      role: m.role,
      content: m.text.trim(),
    }));

  const currentContent = [];
  for (const ref of validRefs) {
    currentContent.push({
      type: 'image',
      image: ref.dataUrl,
    });
  }

  const refInstruction =
    validRefs.length > 0
      ? `[Reference images attached: ${validRefs.length}. Preserve the exact product shape, materials, colors, markings, and key features shown in the reference image(s).]\n\n`
      : '';

  currentContent.push({
    type: 'text',
    text: `${refInstruction}${cleanPrompt}`,
  });

  const result = await generateText({
    model: DEFAULT_IMAGE_MODEL,
    system: SYSTEM_PROMPT,
    messages: [
      ...priorMessages,
      {
        role: 'user',
        content: currentContent,
      },
    ],
  });

  const generatedImages = (result.files || [])
    .filter((file) => file.mediaType && file.mediaType.startsWith('image/'))
    .map((file, idx) => ({
      id: `gen-img-${Date.now()}-${idx}`,
      mediaType: file.mediaType,
      dataUrl: `data:${file.mediaType};base64,${file.base64}`,
    }));

  if (generatedImages.length === 0) {
    throw Object.assign(
      new Error(
        result.text?.trim() ||
          'The model did not return an image. Try describing the product angle, lighting, and background more explicitly.'
      ),
      { statusCode: 502 }
    );
  }

  return {
    model: DEFAULT_IMAGE_MODEL,
    replyText:
      result.text?.trim() ||
      `Generated ${generatedImages.length} image${generatedImages.length > 1 ? 's' : ''}${
        validRefs.length > 0 ? ' preserving your reference product features' : ''
      }.`,
    images: generatedImages,
  };
}
