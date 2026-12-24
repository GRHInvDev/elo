"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"

interface FormSpreadsheetExportSettingsProps {
  enabled: boolean
  onEnabledChange: (value: boolean) => void
}

/**
 * Habilita a exportação dos chamados em planilha (XLSX) ou JSON (apenas para criador e responsáveis).
 */
export function FormSpreadsheetExportSettings({ enabled, onEnabledChange }: FormSpreadsheetExportSettingsProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Exportação de chamados
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Quando ativado, criador e responsáveis podem baixar os chamados em planilha (XLSX) ou JSON, escolhendo o
          período e quais campos do formulário incluir.
        </p>
        <div className="flex items-center space-x-2">
          <Checkbox
            id="spreadsheetExport"
            checked={enabled}
            onCheckedChange={(checked) => onEnabledChange(checked === true)}
          />
          <Label htmlFor="spreadsheetExport" className="font-medium">
            Permitir exportar os chamados em planilha (XLSX) e JSON
          </Label>
        </div>
      </CardContent>
    </Card>
  )
}
