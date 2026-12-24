import { describe, it, expect } from "vitest";
import {
  buildTicketsJsonFile,
  decodeTicketExportCursor,
  encodeTicketExportCursor,
  sanitizeJsonFilename,
  toTicketJson,
  type TicketExportRecord,
} from "../form-json-export";
import type { Field } from "../form-types";

const createdAt = new Date("2026-03-10T12:00:00.000Z");
const updatedAt = new Date("2026-03-11T15:30:00.000Z");

const options = [
  { label: "Alta prioridade", value: "alta" },
  { label: "Baixa prioridade", value: "baixa" },
];

const textField: Field = { id: "f1", type: "text", name: "titulo", label: "Título" };
const comboField: Field = { id: "f2", type: "combobox", name: "prioridade", label: "Prioridade", options };
const multiField: Field = { ...comboField, id: "f3", name: "prioridades", multiple: true };
const fileField: Field = { id: "f4", type: "file", name: "anexo", label: "Anexo" };

const baseRecord: TicketExportRecord = {
  id: "ticket-1",
  number: 210,
  status: "IN_PROGRESS",
  statusComment: "Em análise",
  createdAt,
  updatedAt,
  tags: null,
  responses: [{}],
  user: { firstName: "Ana", lastName: "Souza", email: "ana@example.com", setor: "TI" },
};

const mapTicket = (
  record: Partial<TicketExportRecord>,
  fields: Field[] = [textField],
  tagNames = new Map<string, string>(),
) => toTicketJson({ record: { ...baseRecord, ...record }, fields, tagNames });

const mapValue = (field: Field, value: unknown) =>
  mapTicket({ responses: [{ [field.name]: value }] }, [field]).respostas[0]?.valor;

describe("toTicketJson", () => {
  it("mapeia os dados do chamado", () => {
    expect(mapTicket({ responses: [{ titulo: "Erro no login" }] })).toEqual({
      id: "ticket-1",
      numero: 210,
      status: "IN_PROGRESS",
      statusDescricao: "Em andamento",
      comentarioStatus: "Em análise",
      criadoEm: "2026-03-10T12:00:00.000Z",
      atualizadoEm: "2026-03-11T15:30:00.000Z",
      solicitante: { nome: "Ana Souza", email: "ana@example.com", setor: "TI" },
      responsavel: null,
      tags: [],
      respostas: [{ campo: "titulo", rotulo: "Título", tipo: "text", valor: "Erro no login" }],
    });
  });

  it("usa o e-mail quando o solicitante não tem nome", () => {
    const ticket = mapTicket({ user: { firstName: null, lastName: null, email: "ana@example.com", setor: null } });
    expect(ticket.solicitante).toEqual({ nome: "ana@example.com", email: "ana@example.com", setor: null });
  });

  describe("respostas", () => {
    it("retorna null para campo ausente e para chamado sem respostas", () => {
      expect(mapTicket({ responses: [{}] }).respostas[0]?.valor).toBeNull();
      expect(mapTicket({ responses: [] }).respostas[0]?.valor).toBeNull();
    });

    it("mantém o tipo original do valor", () => {
      expect(mapValue({ id: "n", type: "number", name: "qtd", label: "Qtd" }, 0)).toBe(0);
      expect(mapValue({ id: "c", type: "checkbox", name: "ok", label: "Ok" }, false)).toBe(false);
      expect(mapValue({ id: "p", type: "phone", name: "tel", label: "Tel" }, { phone: "11999999999" })).toEqual({
        phone: "11999999999",
      });
    });

    it("traduz combobox simples e mantém valor sem opção correspondente", () => {
      expect(mapValue(comboField, "alta")).toBe("Alta prioridade");
      expect(mapValue(comboField, "opcao-removida")).toBe("opcao-removida");
    });

    it("traduz combobox múltiplo preservando o array", () => {
      expect(mapValue(multiField, ["alta", "baixa"])).toEqual(["Alta prioridade", "Baixa prioridade"]);
      expect(mapValue(multiField, '["baixa"]')).toEqual(["Baixa prioridade"]);
      expect(mapValue(multiField, [])).toEqual([]);
    });

    it("mantém todos os campos com rótulos repetidos", () => {
      const fields: Field[] = [
        { ...textField, id: "a", name: "obs_1", label: "Observação" },
        { ...textField, id: "b", name: "obs_2", label: "Observação" },
      ];
      const { respostas } = mapTicket({ responses: [{ obs_1: "um", obs_2: "dois" }] }, fields);
      expect(respostas.map((r) => [r.campo, r.rotulo, r.valor])).toEqual([
        ["obs_1", "Observação", "um"],
        ["obs_2", "Observação", "dois"],
      ]);
    });
  });

  describe("arquivos", () => {
    const file = { name: "nota.pdf", url: "/api/files/abc", size: 10, type: "application/pdf", key: "abc" };

    it("mantém metadados e URL", () => {
      expect(mapValue(fileField, [file])).toEqual([file]);
    });

    it("omite conteúdo base64 e mantém nome, tipo e tamanho", () => {
      expect(mapValue(fileField, [{ ...file, url: "data:application/pdf;base64,JVBERi0x" }])).toEqual([
        { ...file, url: null, conteudoOmitido: true },
      ]);
      expect(mapValue(fileField, "data:image/png;base64,iVBORw0K")).toEqual({
        type: "image/png",
        url: null,
        conteudoOmitido: true,
      });
    });

    it("não confunde texto que começa com 'Data:' com arquivo", () => {
      const text = "Data: 10/12, às 14h";
      expect(mapValue(textField, text)).toBe(text);
    });
  });

  describe("responsável", () => {
    const assignedTo = {
      userId: "user-9",
      name: "Bruno Lima",
      email: "bruno@example.com",
      assignedAt: "2026-03-10T13:00:00.000Z",
    };

    it("sai em responsavel e não vaza em respostas", () => {
      const ticket = mapTicket({ responses: [{ titulo: "x", _assignedTo: assignedTo }] });
      expect(ticket.responsavel).toEqual({
        nome: "Bruno Lima",
        email: "bruno@example.com",
        atribuidoEm: "2026-03-10T13:00:00.000Z",
      });
      expect(ticket.respostas.map((r) => r.campo)).toEqual(["titulo"]);
      expect(JSON.stringify(ticket)).not.toContain("_assignedTo");
      expect(JSON.stringify(ticket)).not.toContain("user-9");
    });
  });

  describe("tags", () => {
    it("usa o nome e cai para o id quando a tag foi removida", () => {
      const ticket = mapTicket({ tags: ["t1", "t2"] }, [textField], new Map([["t1", "Urgente"]]));
      expect(ticket.tags).toEqual(["Urgente", "t2"]);
    });
  });

  describe("conversa", () => {
    it("não inclui a chave quando a conversa não foi pedida", () => {
      expect(mapTicket({ chat: undefined })).not.toHaveProperty("conversa");
    });

    it("inclui as mensagens, ou lista vazia quando não há nenhuma", () => {
      const user = { firstName: "Bruno", lastName: null, email: "bruno@example.com" };
      expect(mapTicket({ chat: [{ message: "Olá", createdAt, user }] }).conversa).toEqual([
        { autor: "Bruno", mensagem: "Olá", enviadaEm: "2026-03-10T12:00:00.000Z" },
      ]);
      expect(mapTicket({ chat: [] }).conversa).toEqual([]);
    });
  });
});

describe("cursor de exportação", () => {
  it("recupera a mesma posição codificada", () => {
    expect(decodeTicketExportCursor(encodeTicketExportCursor({ createdAt, id: "ticket-1" }))).toEqual({
      createdAt,
      id: "ticket-1",
    });
  });

  it("retorna null para cursor inválido", () => {
    for (const cursor of ["", "ticket-1", "ontem|ticket-1", "2026-03-10T12:00:00.000Z|"]) {
      expect(decodeTicketExportCursor(cursor)).toBeNull();
    }
  });
});

describe("buildTicketsJsonFile", () => {
  const form = { id: "form-1", title: "CHAMADO DEV" };

  it("monta o envelope com período e total", () => {
    const tickets = [mapTicket({}), mapTicket({ id: "ticket-2" })];
    expect(
      buildTicketsJsonFile({ form, startDate: createdAt, endDate: updatedAt, tickets, exportedAt: updatedAt }),
    ).toEqual({
      formulario: { id: "form-1", titulo: "CHAMADO DEV" },
      exportadoEm: "2026-03-11T15:30:00.000Z",
      periodo: { inicio: "2026-03-10T12:00:00.000Z", fim: "2026-03-11T15:30:00.000Z" },
      total: 2,
      chamados: tickets,
    });
  });

  it("usa null no período quando não há filtro de data", () => {
    const file = buildTicketsJsonFile({ form, tickets: [] });
    expect(file.periodo).toEqual({ inicio: null, fim: null });
    expect(file.total).toBe(0);
  });
});

describe("sanitizeJsonFilename", () => {
  it("troca caracteres inválidos e preserva acentos", () => {
    expect(sanitizeJsonFilename("Solicitação: TI/Dev")).toBe("Solicitação_ TI_Dev.json");
  });

  it("não duplica a extensão, usa nome padrão e limita o tamanho", () => {
    expect(sanitizeJsonFilename("chamados.json")).toBe("chamados.json");
    expect(sanitizeJsonFilename("  ")).toBe("formulario.json");
    expect(sanitizeJsonFilename("a".repeat(200))).toBe(`${"a".repeat(100)}.json`);
  });
});
