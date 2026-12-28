import { describe, it, expect, vi } from "vitest";
import {
  IMAGE_ENCODE_STEPS,
  MAX_UPLOAD_BYTES,
  canReencodeImage,
  encodeWithinLimit,
  prepareFileForUpload,
  renameForMimeType,
  scaleToFit,
} from "../upload-file-preparation";

const blobOf = (size: number) => new Blob([new Uint8Array(size)]);
const fileOf = (size: number, name: string, type: string) =>
  new File([new Uint8Array(size)], name, { type });

describe("MAX_UPLOAD_BYTES", () => {
  it("cabe no limite de 4,5 MB da Vercel depois do base64", () => {
    const base64Length = Math.ceil(MAX_UPLOAD_BYTES / 3) * 4;
    expect(base64Length).toBeLessThan(4_500_000 - 100_000);
  });
});

describe("prepareFileForUpload", () => {
  it("devolve o mesmo arquivo quando ele já cabe", async () => {
    const file = fileOf(100, "foto.png", "image/png");
    await expect(prepareFileForUpload(file, 100)).resolves.toBe(file);
  });

  it.each([
    ["contrato.pdf", "application/pdf"],
    ["animacao.gif", "image/gif"],
  ])("recusa %s acima do limite com mensagem legível", async (name, type) => {
    await expect(prepareFileForUpload(fileOf(101, name, type), 100)).rejects.toThrow(
      `O arquivo "${name}" é grande demais`,
    );
  });
});

describe("encodeWithinLimit", () => {
  it("para na primeira qualidade que couber", async () => {
    const encode = vi.fn().mockResolvedValueOnce(blobOf(200)).mockResolvedValueOnce(blobOf(80));
    const result = await encodeWithinLimit(encode, 100);
    expect(result?.size).toBe(80);
    expect(encode).toHaveBeenCalledTimes(2);
  });

  it("devolve null quando nenhuma qualidade cabe", async () => {
    const encode = vi.fn().mockResolvedValue(blobOf(200));
    await expect(encodeWithinLimit(encode, 100)).resolves.toBeNull();
    expect(encode).toHaveBeenCalledTimes(IMAGE_ENCODE_STEPS.length);
  });
});

describe("helpers de imagem", () => {
  it("reduz mantendo a proporção e nunca amplia", () => {
    expect(scaleToFit(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(scaleToFit(515, 300, 2000)).toEqual({ width: 515, height: 300 });
  });

  it("ajusta a extensão ao novo formato", () => {
    expect(renameForMimeType("festa.box.PNG", "image/webp")).toBe("festa.box.webp");
    expect(renameForMimeType("foto", "image/jpeg")).toBe("foto.jpg");
  });

  it("não recodifica GIF, SVG nem arquivos que não são imagem", () => {
    expect(canReencodeImage("image/jpeg")).toBe(true);
    expect(canReencodeImage("image/gif")).toBe(false);
    expect(canReencodeImage("image/svg+xml")).toBe(false);
    expect(canReencodeImage("application/pdf")).toBe(false);
  });
});
