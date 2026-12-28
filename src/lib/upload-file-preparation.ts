/**
 * A Vercel recusa requisições acima de 4,5 MB com um 413 em texto puro. Como o arquivo
 * viaja em base64 (+33%) dentro do JSON do tRPC, o binário precisa ficar em até 3 MB.
 */
export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

export interface ImageEncodeStep {
  maxDimension: number;
  quality: number;
}

/** Da melhor para a pior qualidade: usa-se a primeira que couber no limite. */
export const IMAGE_ENCODE_STEPS: readonly ImageEncodeStep[] = [
  { maxDimension: 2560, quality: 0.85 },
  { maxDimension: 1920, quality: 0.8 },
  { maxDimension: 1280, quality: 0.75 },
];

/** GIF perderia a animação e SVG deixaria de ser vetorial ao passar pelo canvas. */
const NON_REENCODABLE_IMAGE_TYPES = new Set(["image/gif", "image/svg+xml"]);

export function canReencodeImage(mimeType: string): boolean {
  return mimeType.startsWith("image/") && !NON_REENCODABLE_IMAGE_TYPES.has(mimeType);
}

export function scaleToFit(width: number, height: number, maxDimension: number) {
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function renameForMimeType(fileName: string, mimeType: string): string {
  const extension = mimeType === "image/jpeg" ? "jpg" : mimeType.replace("image/", "");
  const baseName = fileName.replace(/\.[^.]+$/, "");
  return `${baseName || "imagem"}.${extension}`;
}

export async function encodeWithinLimit(
  encode: (step: ImageEncodeStep) => Promise<Blob>,
  maxBytes: number,
): Promise<Blob | null> {
  for (const step of IMAGE_ENCODE_STEPS) {
    const blob = await encode(step);
    if (blob.size <= maxBytes) return blob;
  }
  return null;
}

async function shrinkImage(file: File, maxBytes: number): Promise<File | null> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });

  try {
    // WebP preserva a transparência de PNG/WebP; as demais fotos viram JPEG.
    const outputType =
      file.type === "image/png" || file.type === "image/webp" ? "image/webp" : "image/jpeg";

    const blob = await encodeWithinLimit(async ({ maxDimension, quality }) => {
      const { width, height } = scaleToFit(bitmap.width, bitmap.height, maxDimension);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;

      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas indisponível neste navegador.");
      context.drawImage(bitmap, 0, 0, width, height);

      return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) => (result ? resolve(result) : reject(new Error("Falha ao gerar a imagem."))),
          outputType,
          quality,
        );
      });
    }, maxBytes);

    if (!blob) return null;
    // O navegador pode devolver PNG se não souber gerar WebP: vale o tipo real do blob.
    return new File([blob], renameForMimeType(file.name, blob.type), { type: blob.type });
  } finally {
    bitmap.close();
  }
}

/**
 * Devolve um arquivo que cabe em uma requisição: intacto se já couber, reduzido se for
 * imagem. Lança um erro legível quando não há como fazê-lo caber.
 */
export async function prepareFileForUpload(
  file: File,
  maxBytes: number = MAX_UPLOAD_BYTES,
): Promise<File> {
  if (file.size <= maxBytes) return file;

  if (canReencodeImage(file.type)) {
    try {
      const shrunk = await shrinkImage(file, maxBytes);
      if (shrunk) return shrunk;
    } catch (error) {
      console.warn("[prepareFileForUpload] Não foi possível reduzir a imagem:", error);
    }
  }

  const maxMB = Math.floor((maxBytes / (1024 * 1024)) * 10) / 10;
  throw new Error(
    `O arquivo "${file.name}" é grande demais para envio (máximo de ${maxMB}MB). Reduza o tamanho e tente novamente.`,
  );
}
