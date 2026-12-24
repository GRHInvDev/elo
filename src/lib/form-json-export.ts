import type { Field, FieldType } from "@/lib/form-types"
import { getComboboxOptionLabel, parseStringifiedArray } from "@/lib/form-csv-export"
import type { FormResponseAttendant, ResponseStatus } from "@/types/form-responses"

/** Rótulos de status usados nos arquivos exportados (planilhas e JSON). */
export const EXPORT_STATUS_LABELS: Record<ResponseStatus, string> = {
  NOT_STARTED: "Não iniciado",
  IN_PROGRESS: "Em andamento",
  COMPLETED: "Concluído",
}

export interface TicketJsonAnswer {
  campo: string
  rotulo: string
  tipo: FieldType | null
  valor: unknown
}

export interface TicketJson {
  id: string
  numero: number | null
  status: ResponseStatus
  statusDescricao: string
  comentarioStatus: string | null
  /** ISO 8601 */
  criadoEm: string
  /** ISO 8601 */
  atualizadoEm: string
  solicitante: { nome: string; email: string; setor: string | null }
  responsavel: { nome: string; email: string; atribuidoEm: string | null } | null
  /** Nomes das tags; o id quando a tag não existe mais. */
  tags: string[]
  respostas: TicketJsonAnswer[]
  /** Presente apenas quando a conversa foi solicitada na exportação. */
  conversa?: { autor: string; mensagem: string; enviadaEm: string }[]
}

export interface TicketsJsonFile {
  formulario: { id: string; titulo: string }
  exportadoEm: string
  periodo: { inicio: string | null; fim: string | null }
  total: number
  chamados: TicketJson[]
}

interface ExportUser {
  firstName: string | null
  lastName: string | null
  email: string
}

/** Recorte do FormResponse necessário para montar um TicketJson. */
export interface TicketExportRecord {
  id: string
  number: number | null
  status: ResponseStatus
  statusComment: string | null
  createdAt: Date
  updatedAt: Date
  tags: unknown
  responses: unknown
  user: ExportUser & { setor: string | null }
  /** Omitir quando a conversa não deve sair no arquivo. */
  chat?: { message: string; createdAt: Date; user: ExportUser }[]
}

export function getExportUserName(user: ExportUser): string {
  return [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.email
}

/** Atendente do chamado, gravado em `responses[0]._assignedTo`. */
export function extractAssignedTo(responses: unknown): FormResponseAttendant | null {
  if (!Array.isArray(responses) || responses.length === 0) return null
  const first = responses[0] as Record<string, unknown> | undefined
  if (!first || typeof first !== "object" || !first._assignedTo) return null
  return first._assignedTo as unknown as FormResponseAttendant
}

// Exige `;base64,` para não confundir com texto do usuário, como "Data: 10/12".
const BASE64_DATA_URL = /^data:([^;,\s]*)(?:;[^;,\s]*)*;base64,/i

/**
 * Quando o upload falha, o formulário grava o arquivo inteiro como data URL.
 * Esse conteúdo estouraria o limite de resposta, então sai só o metadado, com
 * `url: null` e `conteudoOmitido: true`.
 */
function omitEmbeddedFiles(value: unknown): unknown {
  if (typeof value === "string") {
    const match = BASE64_DATA_URL.exec(value)
    return match ? { type: match[1] ?? "", url: null, conteudoOmitido: true } : value
  }
  if (Array.isArray(value)) return value.map(omitEmbeddedFiles)
  if (value && typeof value === "object") {
    const result: Record<string, unknown> = {}
    let omitted = false
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === "string" && BASE64_DATA_URL.test(item)) {
        result[key] = null
        omitted = true
      } else {
        result[key] = omitEmbeddedFiles(item)
      }
    }
    if (omitted) result.conteudoOmitido = true
    return result
  }
  return value
}

function toAnswerValue(value: unknown, field: Field): unknown {
  if (value === null || value === undefined) return null

  if (field.type === "combobox") {
    const options = field.options ?? []
    const translate = (item: unknown): unknown => getComboboxOptionLabel(options, item) ?? item
    const list = Array.isArray(value) ? (value as unknown[]) : parseStringifiedArray(value)
    return omitEmbeddedFiles(list ? list.map(translate) : translate(value))
  }

  return omitEmbeddedFiles(value)
}

function toResponsavel(responses: unknown): TicketJson["responsavel"] {
  // O JSON é livre no banco: não presumir que os campos do atendente existam.
  const assignedTo: Partial<FormResponseAttendant> | null = extractAssignedTo(responses)
  if (!assignedTo) return null

  const email = assignedTo.email ?? ""
  const assignedAt = assignedTo.assignedAt
  return {
    nome: assignedTo.name ?? email,
    email,
    atribuidoEm: assignedAt instanceof Date ? assignedAt.toISOString() : (assignedAt ?? null),
  }
}

/**
 * Converte um registro de FormResponse no chamado exportado. `respostas` é uma
 * lista na ordem de `fields`, então rótulos repetidos não se sobrescrevem.
 */
export function toTicketJson(params: {
  record: TicketExportRecord
  fields: Field[]
  tagNames: ReadonlyMap<string, string>
}): TicketJson {
  const { record, fields, tagNames } = params
  const answers =
    (Array.isArray(record.responses)
      ? (record.responses[0] as Record<string, unknown> | null | undefined)
      : null) ?? {}
  const tagIds = Array.isArray(record.tags)
    ? record.tags.filter((tag): tag is string => typeof tag === "string")
    : []

  return {
    id: record.id,
    numero: record.number,
    status: record.status,
    statusDescricao: EXPORT_STATUS_LABELS[record.status],
    comentarioStatus: record.statusComment,
    criadoEm: record.createdAt.toISOString(),
    atualizadoEm: record.updatedAt.toISOString(),
    solicitante: {
      nome: getExportUserName(record.user),
      email: record.user.email,
      setor: record.user.setor,
    },
    responsavel: toResponsavel(record.responses),
    tags: tagIds.map((id) => tagNames.get(id) ?? id),
    respostas: fields.map((field) => ({
      campo: field.name,
      rotulo: field.label,
      tipo: field.type ?? null,
      valor: toAnswerValue(answers[field.name], field),
    })),
    ...(record.chat && {
      conversa: record.chat.map((item) => ({
        autor: getExportUserName(item.user),
        mensagem: item.message,
        enviadaEm: item.createdAt.toISOString(),
      })),
    }),
  }
}

export interface TicketExportCursor {
  createdAt: Date
  id: string
}

/**
 * O cursor guarda a posição (data + id), e não só o id: se o último chamado da
 * página for excluído durante a exportação, a próxima página continua certa.
 */
export function encodeTicketExportCursor(cursor: TicketExportCursor): string {
  return `${cursor.createdAt.toISOString()}|${cursor.id}`
}

/** Retorna null quando o cursor é inválido. */
export function decodeTicketExportCursor(cursor: string): TicketExportCursor | null {
  const separator = cursor.indexOf("|")
  if (separator === -1) return null
  const createdAt = new Date(cursor.slice(0, separator))
  const id = cursor.slice(separator + 1)
  if (Number.isNaN(createdAt.getTime()) || !id) return null
  return { createdAt, id }
}

/** Monta o arquivo final a partir dos chamados já reunidos de todas as páginas. */
export function buildTicketsJsonFile(params: {
  form: { id: string; title: string }
  startDate?: Date
  endDate?: Date
  tickets: TicketJson[]
  exportedAt?: Date
}): TicketsJsonFile {
  const { form, startDate, endDate, tickets, exportedAt = new Date() } = params
  return {
    formulario: { id: form.id, titulo: form.title },
    exportadoEm: exportedAt.toISOString(),
    periodo: {
      inicio: startDate?.toISOString() ?? null,
      fim: endDate?.toISOString() ?? null,
    },
    total: tickets.length,
    chamados: tickets,
  }
}

/** Nome de arquivo seguro com extensão .json. */
export function sanitizeJsonFilename(name: string): string {
  const base = name.replace(/[^\w.\-() À-ɏ]+/g, "_").trim() || "formulario"
  return base.endsWith(".json") ? base.slice(0, 120) : `${base.slice(0, 100)}.json`
}
