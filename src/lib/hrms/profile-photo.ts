import sharp from "sharp";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_PIXELS = 20_000_000;
const MAX_DIMENSION = 10_000;

export async function normalizeHrmsProfilePhoto(input: Buffer): Promise<Buffer> {
  if (!input.length || input.length > MAX_UPLOAD_BYTES) throw new Error("Choose a profile photo up to 10 MB.");
  try {
    const pipeline = sharp(input, { failOn: "error", limitInputPixels: MAX_PIXELS });
    const metadata = await pipeline.metadata();
    if (!metadata.width || !metadata.height || metadata.width > MAX_DIMENSION || metadata.height > MAX_DIMENSION || !["jpeg", "png", "webp"].includes(metadata.format || "")) {
      throw new Error("Use a valid JPEG, PNG, or WebP profile photo within the supported dimensions.");
    }
    const normalized = await pipeline.rotate().resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
    if (normalized.length > 5 * 1024 * 1024) throw new Error("The normalized profile photo exceeds the 5 MB storage limit.");
    await sharp(normalized, { failOn: "error", limitInputPixels: MAX_PIXELS }).metadata();
    return normalized;
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith("Choose") || error.message.startsWith("Use") || error.message.startsWith("The normalized"))) throw error;
    throw new Error("The profile photo is incomplete or invalid. Choose a valid JPEG, PNG, or WebP image.");
  }
}
