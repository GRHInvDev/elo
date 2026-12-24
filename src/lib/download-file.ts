/** MIME de planilha Excel (.xlsx). */
export const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

/** MIME de arquivo JSON. */
export const JSON_MIME = "application/json"

/** Dispara o download de um Blob como arquivo (somente no browser). */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/** Dispara o download de um texto, gravado em UTF-8, como arquivo (somente no browser). */
export function downloadTextFile(text: string, filename: string, mimeType: string): void {
  downloadBlob(new Blob([text], { type: `${mimeType};charset=utf-8` }), filename)
}

/** Decodifica um base64 e dispara o download como arquivo (somente no browser). */
export function downloadBase64File(base64: string, filename: string, mimeType: string): void {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  downloadBlob(new Blob([bytes], { type: mimeType }), filename)
}
