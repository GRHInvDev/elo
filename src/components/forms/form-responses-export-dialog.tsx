"use client"

import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { DateRangePicker } from "@/components/forms/date-range-picker"
import { api } from "@/trpc/react"
import { downloadBase64File, downloadTextFile, JSON_MIME, XLSX_MIME } from "@/lib/download-file"
import { buildTicketsJsonFile, sanitizeJsonFilename } from "@/lib/form-json-export"
import type { Field } from "@/lib/form-types"
import { Download, Loader2 } from "lucide-react"
import { useCollectTicketsJson } from "@/hooks/use-collect-tickets-json"
import { useToast } from "@/hooks/use-toast"

type ExportFormat = "xlsx" | "json"

/** Campos de arquivo só entram no JSON, que leva o nome e o link de cada anexo. */
function getExportableFields(fields: Field[], format: ExportFormat): Field[] {
  return format === "json" ? fields : fields.filter((f) => f.type !== "file")
}

function getFieldIds(fields: Field[]): Set<string> {
  return new Set(fields.map((f) => f.id))
}

interface ExportOptionProps {
  id: string
  label: string
  description: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
}

function ExportOption({ id, label, description, checked, onCheckedChange }: ExportOptionProps) {
  return (
    <div className="flex items-start space-x-2.5 rounded-xl border border-border/70 bg-muted/30 p-3">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-description`}
        className="mt-0.5"
      />
      <Label htmlFor={id} className="grid cursor-pointer gap-1 leading-none">
        <span id={`${id}-label`} className="text-xs font-semibold">
          {label}
        </span>
        <span id={`${id}-description`} className="text-[11px] font-normal leading-normal text-muted-foreground">
          {description}
        </span>
      </Label>
    </div>
  )
}

interface FormResponsesExportDialogProps {
  formId: string
  formTitle: string
  fields: Field[]
}

export function FormResponsesExportDialog({ formId, formTitle, fields }: FormResponsesExportDialogProps) {
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [startDate, setStartDate] = useState<Date | undefined>()
  const [endDate, setEndDate] = useState<Date | undefined>()
  const [format, setFormat] = useState<ExportFormat>("xlsx")
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [groupByUser, setGroupByUser] = useState(false)
  const [includeChat, setIncludeChat] = useState(true)

  const { collect, cancel: cancelCollect, collectedCount, isCollecting } = useCollectTicketsJson()

  const hasSpreadsheetFields = getExportableFields(fields, "xlsx").length > 0
  const exportableFields = useMemo(() => getExportableFields(fields, format), [fields, format])

  /** Cada formato aceita campos diferentes, então a troca recomeça com todos os do novo formato. */
  const changeFormat = (nextFormat: ExportFormat) => {
    setFormat(nextFormat)
    setSelectedIds(getFieldIds(getExportableFields(fields, nextFormat)))
  }

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      changeFormat(hasSpreadsheetFields ? "xlsx" : "json")
      setGroupByUser(false)
      setIncludeChat(true)
    } else {
      cancelCollect()
    }
    setOpen(nextOpen)
  }

  const exportMutation = api.formResponse.exportSpreadsheetXlsx.useMutation({
    onSuccess: (data) => {
      downloadBase64File(data.xlsxBase64, data.filename, XLSX_MIME)
      if (data.truncated) {
        toast({
          title: "Exportação limitada",
          description: `Foram incluídas no máximo ${data.rowCount} linhas. Refine o período se precisar de outro recorte.`,
        })
      } else {
        toast({
          title: "Planilha gerada",
          description: `${data.rowCount} linha(s) exportada(s).`,
        })
      }
      setOpen(false)
    },
    onError: (err) => {
      toast({
        title: "Não foi possível exportar",
        description: err.message,
        variant: "destructive",
      })
    },
  })

  const exportByUserMutation = api.formResponse.exportByUserXlsx.useMutation({
    onSuccess: (data) => {
      downloadBase64File(data.xlsxBase64, data.filename, XLSX_MIME)
      if (data.truncated) {
        toast({
          title: "Exportação limitada",
          description: `Foram incluídas no máximo ${data.rowCount} linhas. Refine o período para outro recorte.`,
        })
      } else {
        toast({
          title: "Planilha gerada",
          description: `${data.rowCount} linha(s) exportada(s), organizada(s) por usuário.`,
        })
      }
      setOpen(false)
    },
    onError: (err) => {
      toast({
        title: "Não foi possível exportar",
        description: err.message,
        variant: "destructive",
      })
    },
  })

  const isPending = exportMutation.isPending || exportByUserMutation.isPending || isCollecting

  const toggleField = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const selectAll = () => setSelectedIds(getFieldIds(exportableFields))
  const clearAll = () => setSelectedIds(new Set())

  const exportJson = async () => {
    try {
      const tickets = await collect({
        formId,
        fieldIds: [...selectedIds],
        startDate,
        endDate,
        includeChat,
      })
      if (!tickets) return

      if (tickets.length === 0) {
        toast({
          title: "Nenhum chamado encontrado",
          description:
            startDate ?? endDate
              ? "Não há chamados no período escolhido."
              : "Este formulário ainda não tem chamados.",
        })
        return
      }

      const file = buildTicketsJsonFile({ form: { id: formId, title: formTitle }, startDate, endDate, tickets })
      downloadTextFile(JSON.stringify(file, null, 2), sanitizeJsonFilename(`${formTitle}-chamados`), JSON_MIME)
      toast({
        title: "JSON gerado",
        description: `${tickets.length} chamado(s) exportado(s).`,
      })
      setOpen(false)
    } catch (error) {
      toast({
        title: "Não foi possível exportar",
        description: error instanceof Error ? error.message : "Tente novamente em instantes.",
        variant: "destructive",
      })
    }
  }

  const handleExport = () => {
    if (selectedIds.size === 0) {
      toast({
        title: "Atenção",
        description: "Selecione ao menos um campo",
        variant: "destructive",
      })
      return
    }
    if (startDate && endDate && startDate > endDate) {
      toast({
        title: "Atenção",
        description: "A data inicial não pode ser posterior à data final",
        variant: "destructive",
      })
      return
    }

    if (format === "json") {
      void exportJson()
      return
    }

    const mutation = groupByUser ? exportByUserMutation : exportMutation
    mutation.mutate({
      formId,
      fieldIds: [...selectedIds],
      startDate,
      endDate,
    })
  }

  if (fields.length === 0) {
    return null
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-2">
          <Download className="h-4 w-4" />
          Exportar chamados
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Exportar chamados</DialogTitle>
          <DialogDescription>
            Escolha o formato, o período (opcional) e os campos do formulário &quot;{formTitle}&quot;. Sempre incluímos
            número, data, status e dados do respondente.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="export-format">Formato</Label>
            <Select
              value={format}
              onValueChange={(value) => changeFormat(value as ExportFormat)}
              disabled={isPending}
            >
              <SelectTrigger id="export-format">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="xlsx" disabled={!hasSpreadsheetFields}>
                  Planilha (XLSX)
                </SelectItem>
                <SelectItem value="json">JSON</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <DateRangePicker
              startDate={startDate}
              endDate={endDate}
              onStartDateChange={setStartDate}
              onEndDateChange={setEndDate}
            />
            <p className="text-xs text-muted-foreground">
              {format === "json"
                ? "Sem período, saem todos os chamados do formulário."
                : "Sem período, saem todos os chamados do formulário, até o limite de linhas da planilha."}
            </p>
          </div>

          {format === "xlsx" ? (
            <ExportOption
              id="export-group-by-user"
              label="Organizar planilha por usuário"
              description="Agrupa as respostas por solicitante e inclui a contagem total de envios de cada um no período."
              checked={groupByUser}
              onCheckedChange={setGroupByUser}
            />
          ) : (
            <ExportOption
              id="export-include-chat"
              label="Incluir conversa dos chamados"
              description="Leva junto as mensagens trocadas em cada chamado."
              checked={includeChat}
              onCheckedChange={setIncludeChat}
            />
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label>Campos do formulário</Label>
              <div className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={selectAll}>
                  Todos
                </Button>
                <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={clearAll}>
                  Limpar
                </Button>
              </div>
            </div>
            {format === "xlsx" && fields.some((f) => f.type === "file") && (
              <p className="text-xs text-muted-foreground">
                Campos de arquivo não entram na planilha; abra o detalhe de cada resposta para ver anexos.
              </p>
            )}
            <ScrollArea className="h-[200px] rounded-md border p-3">
              <div className="space-y-3 pr-3">
                {exportableFields.map((field) => (
                  <div key={field.id} className="flex items-start gap-2">
                    <Checkbox
                      id={`export-field-${field.id}`}
                      checked={selectedIds.has(field.id)}
                      onCheckedChange={(c) => toggleField(field.id, c === true)}
                    />
                    <Label htmlFor={`export-field-${field.id}`} className="cursor-pointer font-normal leading-snug">
                      {field.label}
                      <span className="ml-1 text-xs text-muted-foreground">({field.type})</span>
                    </Label>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" onClick={handleExport} disabled={isPending || selectedIds.size === 0}>
            {isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                <span aria-live="polite">
                  Gerando…{collectedCount ? ` ${collectedCount} chamados` : null}
                </span>
              </>
            ) : (
              <>
                <Download className="mr-2 h-4 w-4" />
                {format === "json" ? "Baixar JSON" : "Baixar XLSX"}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
