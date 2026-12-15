import { type RolesConfig } from "@/types/role-config";
import { hasAccessToAdminRoute } from "@/const/admin-routes";

export function hasAdminAccess(roleConfig: RolesConfig | null, route: string): boolean {
  if (!roleConfig) return false;
  
  // Se é sudo, tem acesso a tudo
  if (roleConfig.sudo) return true;
  
  // Usa a função centralizada para verificar acesso
  return hasAccessToAdminRoute(roleConfig.admin_pages || [], route);
}

export function canCreateForm(roleConfig: RolesConfig | null): boolean {
  if (!roleConfig) return false;
  
  // Se é sudo, pode criar formulários
  if (roleConfig.sudo) return true;
  
  // Verifica permissão específica de criação
  return roleConfig.can_create_form;
}

export function canCreateEvent(roleConfig: RolesConfig | null): boolean {
  if (!roleConfig) return false;

  // Se é sudo, pode criar eventos
  if (roleConfig.sudo) return true;

  // Verifica permissão específica de criação
  return roleConfig.can_create_event;
}

export function canCreateFlyer(roleConfig: RolesConfig | null): boolean {
  if (!roleConfig) return false;

  // Se é sudo, pode criar encartes
  if (roleConfig.sudo) return true;

  // Verifica permissão específica de criação
  return roleConfig.can_create_flyer;
}

export function canCreateBooking(roleConfig: RolesConfig | null): boolean {
  if (!roleConfig) return false;

  // Se é sudo, pode fazer agendamentos
  if (roleConfig.sudo) return true;

  // Verifica permissão específica de criação
  return roleConfig.can_create_booking;
}

export function canLocateCars(roleConfig: RolesConfig | null): boolean {
  if (!roleConfig) return false;

  // Se é sudo, pode fazer agendamentos de carros
  if (roleConfig.sudo) return true;

  // Verifica permissão específica de criação
  return roleConfig.can_locate_cars;
}

/** Gestão do Hall de entrada (comunicação de novos colaboradores) */
export function canManageNewUsersHall(roleConfig: RolesConfig | null): boolean {
  if (!roleConfig) return false;
  if (roleConfig.sudo) return true;
  return roleConfig.can_manage_new_users_hall === true;
}

/**
 * Acesso à Central de Chamados (workspace técnico de atendimento).
 *
 * Concede se:
 * - É sudo.
 * - Tem can_manage_requests = true.
 * - Pode criar formulários (dono natural de chamados — fluxo já existente para owners).
 *
 * A página adicional verifica se o usuário é owner de algum form via
 * api.form.isOwnerOfAnyForm para o caso em que o painel de chamados é dele,
 * mas a navegação/botão é controlada por esta função.
 */
export function canManageRequests(roleConfig: RolesConfig | null): boolean {
  if (!roleConfig) return false;
  if (roleConfig.isTotem) return false;
  if (roleConfig.sudo) return true;
  if (roleConfig.can_manage_requests) return true;
  if (roleConfig.can_create_form) return true;
  return false;
}

export function canCreateSolicitacoes(roleConfig: RolesConfig | null): boolean {
  if (!roleConfig) return false;

  // Se é sudo, pode criar solicitações
  if (roleConfig.sudo) return true;

  // Verifica permissão específica
  return roleConfig.can_create_solicitacoes ?? false;
}

// SISTEMA SIMPLIFICADO: Todos podem visualizar tudo
export function canViewShop(): boolean {
  return true;
}

export function canViewForms(roleConfig: RolesConfig | null): boolean {
  // Todos podem visualizar formulários, exceto usuários TOTEM
  if (!roleConfig) return false;
  return !roleConfig.isTotem;
}

/** Hall de entrada (novos colaboradores): público na intranet, inclusive para usuários TOTEM. */
export function canViewHallEntrada(roleConfig: RolesConfig | null): boolean {
  if (!roleConfig) return false;
  return true;
}

export function canViewEvents(roleConfig: RolesConfig | null): boolean {
  // Todos podem visualizar eventos, exceto usuários TOTEM
  if (!roleConfig) return false;
  return !roleConfig.isTotem;
}

export function canViewFlyers(roleConfig: RolesConfig | null): boolean {
  // Todos podem visualizar encartes, exceto usuários TOTEM
  if (!roleConfig) return false;
  return !roleConfig.isTotem;
}

export function canViewRooms(roleConfig: RolesConfig | null): boolean {
  // Todos podem visualizar salas, exceto usuários TOTEM
  if (!roleConfig) return false;
  return !roleConfig.isTotem;
}

export function canViewCars(roleConfig: RolesConfig | null): boolean {
  // Todos podem visualizar carros, exceto usuários TOTEM
  if (!roleConfig) return false;
  return !roleConfig.isTotem;
}

export function canViewEmotionRuler(roleConfig: RolesConfig | null): boolean {
  // Régua de Emoções liberada para todos os usuários, exceto TOTEM/desativado
  // (alinhado aos demais módulos de visualização). O campo can_view_emotion_ruler
  // permanece no schema por compatibilidade, mas não restringe mais a visualização.
  if (!roleConfig) return false;
  return !roleConfig.isTotem;
}

/**
 * FONTE ÚNICA DA REGRA DE VISIBILIDADE DE FORMULÁRIOS.
 * Usada pela listagem, pelo `getById` e pelas páginas (/forms/[id], respond, responses).
 *
 * Ordem de decisão (a primeira que casar vale):
 * 1. Sem roleConfig/usuário, ou TOTEM            -> NEGA
 * 2. Criador ou responsável (ownerIds)           -> LIBERA (nunca é ocultado)
 * 3. Está em visible_forms do usuário            -> LIBERA
 * 4. Está em hidden_forms do usuário             -> NEGA (vale inclusive para sudo/admin)
 * 5. sudo ou can_create_form                     -> LIBERA
 * 6. Formulário privado                          -> só se estiver em allowedUsers ou allowedSectors
 * 7. Formulário público                          -> LIBERA
 *
 * @param roleConfig - Configuração de roles do usuário (use getEffectiveRoleConfig no servidor)
 * @param formId - ID do formulário
 * @param userId - ID do usuário
 * @param form - Dados do formulário (userId, ownerIds, isPrivate, allowedUsers, allowedSectors)
 * @param userSetor - Setor do usuário (opcional)
 * @returns true se o usuário pode acessar o formulário
 */
export function canAccessForm(
  roleConfig: RolesConfig | null,
  formId: string,
  userId: string | null | undefined,
  form: {
    userId: string;
    ownerIds?: string[] | null;
    isPrivate?: boolean | null;
    allowedUsers?: string[] | null;
    allowedSectors?: string[] | null;
  },
  userSetor?: string | null
): boolean {
  if (!roleConfig || !userId) return false;

  // 1. TOTEMs não podem acessar
  if (roleConfig.isTotem) return false;

  // 2. Criador ou responsável: sempre tem acesso
  if (form.userId === userId) return true;
  if (form.ownerIds?.includes(userId)) return true;

  // 3. Explicitamente visível para o usuário
  if (roleConfig.visible_forms?.includes(formId)) return true;

  // 4. Explicitamente oculto para o usuário (vale também para sudo/admin)
  if (roleConfig.hidden_forms?.includes(formId)) return false;

  // 5. Admin de formulários
  if (roleConfig.sudo || roleConfig.can_create_form) return true;

  // 6. Privado: precisa estar na lista de usuários ou de setores permitidos
  if (form.isPrivate) {
    const isAllowedUser = form.allowedUsers?.includes(userId) ?? false;
    const isAllowedSector = form.allowedSectors?.includes(userSetor ?? "") ?? false;
    return isAllowedUser || isAllowedSector;
  }

  // 7. Público
  return true;
}

export function getAccessibleForms<T extends { id: string }>(
  roleConfig: RolesConfig | null,
  forms: T[]
): T[] {
  // SISTEMA SIMPLIFICADO: Todos podem ver todos os formulários, exceto TOTEMs
  if (!roleConfig) return [];
  if (roleConfig.isTotem) return [];
  return forms;
}

/**
 * Regra de negócio para edição de templates de formulário (segurança):
 * Apenas os seguintes perfis podem editar a estrutura de um formulário:
 * - Criador do formulário (userId do form)
 * - Usuários listados em ownerIds do formulário
 * - Usuários com role_config.sudo
 * - Usuários com role_config.can_create_form (admin de formulários)
 *
 * Ter acesso às respostas (allowedUsers/allowedSectors em formulário privado,
 * ou formulário público) NÃO concede permissão de edição do template.
 */

/**
 * Verifica se o usuário pode editar um formulário específico (template).
 *
 * Um usuário pode editar apenas se for: criador, owner explícito, sudo ou can_create_form.
 * Acesso às respostas (visibilidade/responder) não concede edição.
 *
 * @param roleConfig - Configuração de roles do usuário
 * @param userId - ID do usuário
 * @param formId - ID do formulário (usado apenas para consistência de assinatura; não afeta a regra endurecida)
 * @param form - Dados do formulário (userId, ownerIds)
 * @param _userSetor - Setor do usuário (não usado na regra de edição; mantido por compatibilidade)
 * @returns true se o usuário pode editar o formulário
 */
export function canEditForm(
  roleConfig: RolesConfig | null,
  userId: string | null | undefined,
  formId: string,
  form: {
    userId: string;
    ownerIds?: string[] | null;
    isPrivate?: boolean | null;
    allowedUsers?: string[] | null;
    allowedSectors?: string[] | null;
  },
  _userSetor?: string | null
): boolean {
  if (!roleConfig || !userId) return false;

  if (roleConfig.isTotem) return false;

  if (form.userId === userId) return true;
  if (form.ownerIds?.includes(userId)) return true;
  if (roleConfig.sudo || roleConfig.can_create_form) return true;

  return false;
}
