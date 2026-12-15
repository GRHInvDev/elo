import { v4 as uuidv4 } from "uuid"

export type FieldType = "text" | "number" | "checkbox" | "formatted" | "combobox" | "file" | "textarea" | "dynamic" | "phone"

export type DynamicType = "user_name" | "user_sector"

export type FormattedType = "cpf" | "cnpj" | "phone" | "email"

export interface FieldOption {
  label: string
  value: string
}

export interface BaseField {
  id: string
  type: FieldType
  name: string
  label: string
  placeholder?: string
  required?: boolean
  helpText?: string
  showInList?: boolean
}

export interface TextField extends BaseField {
  type: "text"
  minLength?: number
  maxLength?: number
}

export interface NumberField extends BaseField {
  type: "number"
  min?: number
  max?: number
  step?: number
}

export interface CheckboxField extends BaseField {
  type: "checkbox"
}

export interface FormattedField extends BaseField {
  type: "formatted"
  formattedType?: FormattedType
  isWhatsapp?: boolean
  askPhoneType?: boolean
}

export interface ComboboxField extends BaseField {
  type: "combobox"
  options?: FieldOption[]
  multiple?: boolean
}

export interface FileField extends BaseField {
  type: "file"
  acceptedFileTypes?: string
  maxFileSize?: number
  multipleFiles?: boolean
}

export interface TextareaField extends BaseField {
  type: "textarea"
  rows?: number
  minLength?: number
  maxLength?: number
}

export interface DynamicField extends BaseField {
  type: "dynamic"
  dynamicType: DynamicType
}

export interface PhoneField extends BaseField {
  type: "phone"
  isWhatsapp?: boolean
  askPhoneType?: boolean
}

export type Field = TextField | NumberField | CheckboxField | FormattedField | ComboboxField | FileField | TextareaField | DynamicField | PhoneField

export function getFieldTypeLabel(type: FieldType): string {
  switch (type) {
    case "text":
      return "Texto"
    case "number":
      return "Número"
    case "checkbox":
      return "Checkbox"
    case "formatted":
      return "Texto Formatado"
    case "combobox":
      return "Combobox"
    case "file":
      return "Arquivo"
    case "textarea":
      return "Texto Longo"
    case "dynamic":
      return "Dado Dinâmico"
    case "phone":
      return "Número de Celular"
    default:
      return type
  }
}

export function createDefaultField(type: FieldType): Field {
  const id = uuidv4()
  const name = `field_${id.substring(0, 8)}`

  const baseField: BaseField = {
    id,
    type,
    name,
    label: getFieldTypeLabel(type),
  }

  switch (type) {
    case "text":
      return {
        ...baseField,
        type: "text",
      }
    case "number":
      return {
        ...baseField,
        type: "number",
      }
    case "checkbox":
      return {
        ...baseField,
        type: "checkbox",
      }
    case "formatted":
      return {
        ...baseField,
        type: "formatted",
        formattedType: "cpf",
      }
    case "phone":
      return {
        ...baseField,
        type: "phone",
        label: "Número de Celular",
        placeholder: "(99) 99999-9999",
        isWhatsapp: true,
        askPhoneType: false,
      }
    case "combobox":
      return {
        ...baseField,
        type: "combobox",
        options: [
          { label: "Opção 1", value: "option1" },
          { label: "Opção 2", value: "option2" },
        ],
      }
    case "file":
      return {
        ...baseField,
        type: "file",
        acceptedFileTypes: ".pdf,.jpg,.png",
      }
    case "textarea":
      return {
        ...baseField,
        type: "textarea",
        rows: 3,
      }
    case "dynamic":
      return {
        ...baseField,
        type: "dynamic",
        dynamicType: "user_name",
        label: "Nome do Usuário",
      }
    default:
      return {
        ...baseField,
        type: "text",
      }
  }
}

/**
 * Garante que todo campo tenha `name` único e não vazio.
 * O `name` é a chave usada pelo react-hook-form e nas respostas; um valor vazio
 * (ex.: limpar o "Nome (ID)" no editor) quebra a renderização do formulário inteiro.
 */
export function normalizeFields<T extends { id: string; name?: string | null }>(fields: T[]): T[] {
  const used = new Set<string>()
  return fields.map((field) => {
    const base = (field.name ?? "").trim() || `field_${field.id.slice(0, 8)}`
    let name = base
    let n = 2
    while (used.has(name)) name = `${base}_${n++}`
    used.add(name)
    return name === field.name ? field : { ...field, name }
  })
}
