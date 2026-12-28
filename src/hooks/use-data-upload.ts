"use client";

import { useState, useCallback } from "react";
import { api } from "@/trpc/react";
import { prepareFileForUpload } from "@/lib/upload-file-preparation";

export interface UploadedFileResult {
  id: string;
  url: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  fileHash: string;
  ufsUrl?: string;
}

interface UseDataUploadOptions {
  entityType?: string;
  entityId?: string;
  entityField?: string;
  maxFileSizeMB?: number;
  onClientUploadComplete?: (files: UploadedFileResult[]) => void;
  onUploadError?: (error: Error) => void;
  onUploadBegin?: (fileName: string) => void;
}

export function useDataUpload(options: UseDataUploadOptions = {}) {
  const {
    entityType = "GENERAL",
    entityId,
    entityField,
    maxFileSizeMB = 16,
    onClientUploadComplete,
    onUploadError,
    onUploadBegin,
  } = options;

  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);

  const uploadMutation = api.file.upload.useMutation();

  const readFileAsDataUrl = useCallback((file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error("Erro ao ler dados do arquivo."));
      reader.readAsDataURL(file);
    });
  }, []);

  const startUpload = useCallback(
    async (files: File[]): Promise<UploadedFileResult[]> => {
      if (!files || files.length === 0) return [];

      setIsUploading(true);
      setProgress(10);

      const uploadedResults: UploadedFileResult[] = [];

      try {
        if (files[0]) {
          onUploadBegin?.(files[0].name);
        }

        for (const file of files) {
          if (file.size > maxFileSizeMB * 1024 * 1024) {
            throw new Error(`O arquivo "${file.name}" excede o tamanho máximo de ${maxFileSizeMB}MB.`);
          }
        }

        setProgress(30);

        // Prepara tudo antes de enviar: um arquivo inválido não deixa envios pela metade.
        // Em sequência, para não decodificar várias fotos grandes ao mesmo tempo na memória.
        const preparedFiles: File[] = [];
        for (const file of files) {
          preparedFiles.push(await prepareFileForUpload(file));
        }

        // Uma requisição por vez: juntas, elas voltariam a estourar o limite da Vercel
        // (o cliente tRPC agrupa chamadas simultâneas em um único corpo).
        for (const [index, file] of preparedFiles.entries()) {
          const result = await uploadMutation.mutateAsync({
            base64Data: await readFileAsDataUrl(file),
            fileName: file.name,
            mimeType: file.type || "application/octet-stream",
            entityType,
            entityId,
            entityField,
          });

          uploadedResults.push({
            id: result.id,
            url: result.url,
            ufsUrl: result.url,
            fileName: result.fileName ?? file.name,
            fileSize: result.fileSize,
            mimeType: result.mimeType,
            fileHash: result.fileHash,
          });
          setProgress(30 + Math.round(((index + 1) / preparedFiles.length) * 70));
        }

        onClientUploadComplete?.(uploadedResults);
        setIsUploading(false);
        return uploadedResults;
      } catch (err: unknown) {
        setIsUploading(false);
        setProgress(0);
        let error: Error;
        if (err instanceof Error) {
          error = err;
        } else if (typeof err === "object" && err !== null && "message" in err) {
          error = new Error(String(err.message));
        } else {
          error = new Error("Erro durante o upload");
        }
        // Mantém no formulário o que já foi salvo antes da falha.
        if (uploadedResults.length > 0 && uploadedResults.length < files.length) {
          onClientUploadComplete?.(uploadedResults);
        }
        onUploadError?.(error);
        throw error;
      }
    },
    [
      entityType,
      entityId,
      entityField,
      maxFileSizeMB,
      onClientUploadComplete,
      onUploadError,
      onUploadBegin,
      readFileAsDataUrl,
      uploadMutation,
    ]
  );

  return {
    startUpload,
    isUploading,
    progress,
  };
}