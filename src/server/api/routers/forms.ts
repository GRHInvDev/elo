import { createTRPCRouter, protectedProcedure } from "../trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { Field } from "@/lib/form-types"
import { type InputJsonValue } from "@prisma/client/runtime/library";
import type { RolesConfig } from "@/types/role-config";
import { getEffectiveRoleConfig } from "@/lib/effective-role-config";
import { canAccessForm, canEditForm } from "@/lib/access-control";



export const formsRouter = createTRPCRouter({
    create: protectedProcedure
        .input(z.object({
            title: z.string().min(1, "O nome é obrigatório."),
            description: z.string().optional(),
            fields: z.custom<Field[]>(),
            isPrivate: z.boolean().default(false),
            allowedUsers: z.array(z.string()).default([]),
            allowedSectors: z.array(z.string()).default([]),
            ownerIds: z.array(z.string()).default([]),
            spreadsheetExportEnabled: z.boolean().default(false),
        }))
        .mutation(async ({ ctx, input }) => {
            const cleanAllowedUsers = (input.allowedUsers ?? []).filter((id): id is string => Boolean(id && typeof id === "string" && id.trim().length > 0));
            const cleanAllowedSectors = (input.allowedSectors ?? []).filter((s): s is string => Boolean(s && typeof s === "string" && s.trim().length > 0));
            const cleanOwnerIds = (input.ownerIds ?? []).filter((id): id is string => Boolean(id && typeof id === "string" && id.trim().length > 0));

            const form = await ctx.db.form.create({
                data: {
                    title: input.title,
                    description: input.description,
                    fields: input.fields as unknown as InputJsonValue[],
                    userId: ctx.auth.userId,
                    isPrivate: input.isPrivate,
                    allowedUsers: cleanAllowedUsers,
                    allowedSectors: cleanAllowedSectors,
                    ownerIds: cleanOwnerIds,
                    spreadsheetExportEnabled: input.spreadsheetExportEnabled,
                }
            });

            // Se é privado, configurar visibilidade para todos os usuários permitidos e setores
            if (input.isPrivate) {
                // Buscar todos os usuários que devem ter acesso
                const usersToUpdate = new Set<string>();

                // Responsáveis nunca podem ser ocultados
                cleanOwnerIds.forEach(ownerId => usersToUpdate.add(ownerId));

                // Adicionar usuários específicos
                input.allowedUsers.forEach(userId => usersToUpdate.add(userId));

                // Adicionar usuários dos setores permitidos
                if (input.allowedSectors.length > 0) {
                    const usersFromSectors = await ctx.db.user.findMany({
                        where: {
                            setor: { in: input.allowedSectors }
                        },
                        select: { id: true }
                    });
                    usersFromSectors.forEach(user => usersToUpdate.add(user.id));
                }

                // Atualizar role_config para todos os outros usuários (esconder o formulário)
                // Otimização: Identificar usuários afetados e realizar atualização em lote
                const usersToHideForm = await ctx.db.user.findMany({
                    where: {
                        AND: [
                            { id: { not: ctx.auth.userId } },
                            { id: { notIn: Array.from(usersToUpdate) } }
                        ]
                    },
                    select: { id: true, role_config: true }
                });

                const updates = usersToHideForm.map(user => {
                    const currentConfig = (user.role_config as RolesConfig) || {
                        sudo: false,
                        admin_pages: [],
                        can_create_form: false,
                        can_create_event: false,
                        can_create_flyer: false,
                        can_create_booking: false,
                        can_locate_cars: false,
                        can_view_dre_report: false,
                    };

                    const hiddenForms = currentConfig.hidden_forms ?? [];
                    if (!hiddenForms.includes(form.id)) {
                        const newConfig = {
                            ...currentConfig,
                            hidden_forms: [...hiddenForms, form.id]
                        };
                        return ctx.db.user.update({
                            where: { id: user.id },
                            data: { role_config: newConfig }
                        });
                    }
                    return null;
                }).filter((update): update is NonNullable<typeof update> => update !== null);
                if (updates.length > 0) {
                    // Executar atualizações em transação para atomicidade
                    // Se houver muitos usuários, idealmente processar em chunks, mas aqui faremos em uma transação única
                    await ctx.db.$transaction(updates);
                }
            }

            return form;
        }),

    update: protectedProcedure
        .input(z.object({
            id: z.string(),
            title: z.string().min(1, "O nome é obrigatório."),
            description: z.string().optional(),
            fields: z.custom<Field[]>(),
            isPrivate: z.boolean().optional(),
            allowedUsers: z.array(z.string()).optional(),
            allowedSectors: z.array(z.string()).optional(),
            ownerIds: z.array(z.string()).optional(),
            spreadsheetExportEnabled: z.boolean().optional(),
        }))
        .mutation(async ({ ctx, input }) => {
            // Buscar o formulário existente para verificar permissões
            const existingForm = await ctx.db.form.findUnique({
                where: { id: input.id },
                select: {
                    userId: true,
                    ownerIds: true,
                    isPrivate: true,
                    allowedUsers: true,
                    allowedSectors: true,
                }
            });

            if (!existingForm) {
                throw new TRPCError({
                    code: "NOT_FOUND",
                    message: "Formulário não encontrado",
                });
            }

            // Buscar dados do usuário atual (desativado = role efetivo TOTEM)
            const currentUser = await ctx.db.user.findUnique({
                where: { id: ctx.auth.userId },
                select: {
                    id: true,
                    setor: true,
                    role_config: true,
                    is_active: true,
                }
            });

            if (!currentUser) {
                throw new TRPCError({
                    code: "NOT_FOUND",
                    message: "Usuário não encontrado",
                });
            }

            const roleConfig = getEffectiveRoleConfig(currentUser);

            const canEdit = canEditForm(
                roleConfig,
                currentUser.id,
                input.id,
                existingForm,
                currentUser.setor
            );

            if (!canEdit) {
                throw new TRPCError({
                    code: "FORBIDDEN",
                    message: "Você não tem permissão para editar este formulário",
                });
            }

            const cleanAllowedUsers = input.allowedUsers !== undefined
                ? input.allowedUsers.filter((id): id is string => Boolean(id && typeof id === "string" && id.trim().length > 0))
                : undefined;
            const cleanAllowedSectors = input.allowedSectors !== undefined
                ? input.allowedSectors.filter((s): s is string => Boolean(s && typeof s === "string" && s.trim().length > 0))
                : undefined;
            const cleanOwnerIds = input.ownerIds !== undefined
                ? input.ownerIds.filter((id): id is string => Boolean(id && typeof id === "string" && id.trim().length > 0))
                : undefined;

            const form = await ctx.db.form.update({
                data: {
                    title: input.title,
                    description: input.description,
                    fields: input.fields as unknown as InputJsonValue[],
                    // Não alterar userId - o criador do formulário não deve mudar
                    ...(input.isPrivate !== undefined ? { isPrivate: input.isPrivate } : {}),
                    ...(cleanAllowedUsers !== undefined ? { allowedUsers: cleanAllowedUsers } : {}),
                    ...(cleanAllowedSectors !== undefined ? { allowedSectors: cleanAllowedSectors } : {}),
                    ...(cleanOwnerIds !== undefined ? { ownerIds: cleanOwnerIds } : {}),
                    ...(input.spreadsheetExportEnabled !== undefined
                        ? { spreadsheetExportEnabled: input.spreadsheetExportEnabled }
                        : {}),
                },
                where: {
                    id: input.id
                }
            });

            // Se a configuração de privacidade foi alterada, atualizar role_config dos usuários
            if (input.isPrivate !== undefined) {
                if (input.isPrivate) {
                    // Mesma lógica da criação para formulários privados
                    const usersToUpdate = new Set<string>();

                    // Quem salva, o criador e os responsáveis (ownerIds) nunca podem ser ocultados:
                    // sem isso, um responsável que não está em allowedUsers perdia o acesso (404)
                    // quando outra pessoa salvava o formulário.
                    usersToUpdate.add(ctx.auth.userId);
                    usersToUpdate.add(existingForm.userId);
                    const effectiveOwnerIds = cleanOwnerIds ?? existingForm.ownerIds ?? [];
                    effectiveOwnerIds.forEach(ownerId => usersToUpdate.add(ownerId));

                    // Usuários e setores efetivos (os enviados ou, se omitidos, os já gravados)
                    const effectiveAllowedUsers = cleanAllowedUsers ?? existingForm.allowedUsers ?? [];
                    const effectiveAllowedSectors = cleanAllowedSectors ?? existingForm.allowedSectors ?? [];
                    effectiveAllowedUsers.forEach(userId => usersToUpdate.add(userId));

                    // Adicionar usuários dos setores permitidos
                    if (effectiveAllowedSectors.length > 0) {
                        const usersFromSectors = await ctx.db.user.findMany({
                            where: {
                                setor: { in: effectiveAllowedSectors }
                            },
                            select: { id: true }
                        });
                        usersFromSectors.forEach(user => usersToUpdate.add(user.id));
                    }

                    const allUsers = await ctx.db.user.findMany({
                        select: { id: true, role_config: true }
                    });

                    for (const user of allUsers) {
                        if (user.id === ctx.auth.userId || usersToUpdate.has(user.id)) {
                            // Para usuários com acesso, remover da lista de ocultos
                            const currentConfig = (user.role_config as RolesConfig) || {
                                sudo: false,
                                admin_pages: [],
                                can_create_form: false,
                                can_create_event: false,
                                can_create_flyer: false,
                                can_create_booking: false,
                                can_locate_cars: false,
                            };

                            if (currentConfig.hidden_forms?.includes(input.id)) {
                                const newConfig = {
                                    ...currentConfig,
                                    hidden_forms: currentConfig.hidden_forms.filter(id => id !== input.id)
                                };

                                await ctx.db.user.update({
                                    where: { id: user.id },
                                    data: { role_config: newConfig }
                                });
                            }
                        } else {
                            // Para outros usuários, adicionar à lista de ocultos
                            const currentConfig = (user.role_config as RolesConfig) || {
                                sudo: false,
                                admin_pages: [],
                                can_create_form: false,
                                can_create_event: false,
                                can_create_flyer: false,
                                can_create_booking: false,
                                can_locate_cars: false,
                            };

                            const hiddenForms = currentConfig.hidden_forms ?? [];
                            if (!hiddenForms.includes(input.id)) {
                                const newConfig = {
                                    ...currentConfig,
                                    hidden_forms: [...hiddenForms, input.id]
                                };

                                await ctx.db.user.update({
                                    where: { id: user.id },
                                    data: { role_config: newConfig }
                                });
                            }
                        }
                    }
                } else if (!input.isPrivate) {
                    // Se tornou público, remover de todas as listas de ocultos
                    const allUsers = await ctx.db.user.findMany({
                        select: { id: true, role_config: true }
                    });

                    for (const user of allUsers) {
                        const currentConfig = (user.role_config as RolesConfig);
                        if (currentConfig?.hidden_forms?.includes(input.id)) {
                            const newConfig = {
                                ...currentConfig,
                                hidden_forms: currentConfig.hidden_forms.filter(id => id !== input.id)
                            };

                            await ctx.db.user.update({
                                where: { id: user.id },
                                data: { role_config: newConfig }
                            });
                        }
                    }
                }
            }

            return form;
        }),

    delete: protectedProcedure
        .input(z.object({
            id: z.string(),
        }))
        .mutation(async ({ ctx, input }) => {
            const form = await ctx.db.form.findUnique({
                where: { id: input.id }
            });

            if (!form) {
                throw new TRPCError({
                    code: "NOT_FOUND",
                    message: "Formulário não encontrado",
                });
            }

            const userId = ctx.auth.userId;

            // Buscar o usuário para verificar role_config (admin check)
            const caller = await ctx.db.user.findUnique({
                where: { id: userId },
                select: { role_config: true }
            });
            const roleConfig = caller?.role_config as RolesConfig | null;
            const isSuperAdmin = (roleConfig?.sudo ?? false) || (roleConfig?.admin_pages?.includes("/admin") ?? false);

            const canDelete =
                form.userId === userId ||
                form.ownerIds.includes(userId) ||
                isSuperAdmin;

            if (!canDelete) {
                throw new TRPCError({
                    code: "FORBIDDEN",
                    message: "Você não tem permissão para excluir este formulário",
                });
            }

            return await ctx.db.$transaction(async (tx) => {
                // Remove references from hidden_forms and visible_forms
                const usersWithRef = await tx.user.findMany({
                    where: {
                        OR: [
                            { role_config: { path: ['hidden_forms'], array_contains: input.id } },
                            { role_config: { path: ['visible_forms'], array_contains: input.id } }
                        ]
                    },
                    select: { id: true, role_config: true }
                });

                for (const user of usersWithRef) {
                    const rc = user.role_config as RolesConfig;
                    const newHidden = rc.hidden_forms?.filter(id => id !== input.id);
                    const newVisible = rc.visible_forms?.filter(id => id !== input.id);

                    if (newHidden?.length !== rc.hidden_forms?.length || newVisible?.length !== rc.visible_forms?.length) {
                        await tx.user.update({
                            where: { id: user.id },
                            data: {
                                role_config: {
                                    ...rc,
                                    hidden_forms: newHidden,
                                    visible_forms: newVisible
                                }
                            }
                        });
                    }
                }

                return await tx.form.delete({
                    where: {
                        id: input.id
                    }
                });
            });
        }),

    list: protectedProcedure
        .query(async ({ ctx }) => {
            // Buscar dados do usuário atual (desativado = role efetivo TOTEM)
            const currentUser = await ctx.db.user.findUnique({
                where: { id: ctx.auth.userId },
                select: {
                    id: true,
                    setor: true,
                    role_config: true,
                    is_active: true,
                }
            });

            if (!currentUser) {
                return [];
            }

            const roleConfig = getEffectiveRoleConfig(currentUser);
            const isSuperAdmin = (roleConfig?.sudo ?? false) || (roleConfig?.admin_pages?.includes("/admin") ?? false);

            const allForms = await ctx.db.form.findMany({
                select: {
                    id: true,
                    title: true,
                    description: true,
                    fields: true,
                    isPrivate: true,
                    spreadsheetExportEnabled: true,
                    createdAt: true,
                    updatedAt: true,
                    userId: true,
                    ownerIds: true,
                    allowedUsers: true,
                    allowedSectors: true,
                    user: {
                        select: {
                            id: true,
                            firstName: true,
                            lastName: true,
                            email: true,
                            setor: true,
                        }
                    }
                }
            });

            return allForms.filter(form => {
                // TOTEMs não podem ver nenhum formulário
                if (roleConfig?.isTotem) {
                    return false;
                }

                // Se é o criador do formulário, responsável ou administrador global, sempre pode ver
                if (form.userId === currentUser.id || form.ownerIds.includes(currentUser.id) || isSuperAdmin) {
                    return true;
                }

                // Mesma regra da página de detalhe (evita listar o que dá 404/redirect ao abrir)
                if (!canAccessForm(roleConfig, form.id, currentUser.id, form, currentUser.setor)) {
                    return false;
                }

                // Se o usuário tem formulários específicos bloqueados
                if (roleConfig?.hidden_forms?.includes(form.id)) {
                    return false;
                }

                // Se o usuário tem uma lista específica de formulários permitidos
                if (roleConfig?.visible_forms && roleConfig.visible_forms.length > 0) {
                    return roleConfig.visible_forms.includes(form.id);
                }

                // Por padrão, todos podem ver todos os formulários (exceto os bloqueados)
                return true;
            });
        }),

    /** Lista formulários em que o usuário é responsável (criador ou em ownerIds) para uso no filtro do Kanban. */
    listForKanbanFilter: protectedProcedure.query(async ({ ctx }) => {
        const currentUserId = ctx.auth.userId;
        return ctx.db.form.findMany({
            where: {
                OR: [
                    { userId: currentUserId },
                    { ownerIds: { has: currentUserId } },
                ],
            },
            select: { id: true, title: true, fields: true, spreadsheetExportEnabled: true },
            orderBy: { title: "asc" },
        });
    }),

    getById: protectedProcedure
        .input(
            z.union([
                z.string(),
                z.object({
                    id: z.string(),
                }),
            ]),
        )
        .query(async ({ ctx, input }) => {
            const formId = typeof input === "string" ? input : input.id;
            const form = await ctx.db.form.findUnique({
                where: {
                    id: formId,
                },
                include: {
                    user: {
                        select: {
                            id: true,
                            firstName: true,
                            lastName: true,
                            imageUrl: true, // Assuming avatarUrl is imageUrl based on other files
                            // Add other safe fields if necessary
                        }
                    }
                }
            });

            if (!form) return null;

            const userId = ctx.auth.userId;
            const allowedUsersList = form.allowedUsers ?? [];
            const allowedSectorsList = form.allowedSectors ?? [];
            const ownerIdsList = form.ownerIds ?? [];

            // Enforce visibility rules
            if (form.isPrivate) {
                if (form.userId !== userId && !ownerIdsList.includes(userId)) {
                    // Check specific access
                    if (!allowedUsersList.includes(userId)) {
                        // Check sector access (desativado = role efetivo TOTEM)
                        const user = await ctx.db.user.findUnique({
                            where: { id: userId },
                            select: { setor: true, role_config: true, is_active: true }
                        });

                        const roleConfig = getEffectiveRoleConfig(user);
                        const isHidden = roleConfig?.hidden_forms?.includes(form.id) ?? false;
                        const isVisible = roleConfig?.visible_forms?.includes(form.id) ?? false;

                        if (!isVisible && isHidden) return null;

                        // Se não tem acesso explícito
                        if (!user?.role_config && !allowedSectorsList.includes(user?.setor ?? "")) {
                            const canView =
                                (roleConfig?.visible_forms?.includes(form.id) ?? false) ||
                                (!(roleConfig?.hidden_forms?.includes(form.id) ?? false) && !(roleConfig?.isTotem ?? false) &&
                                    (allowedSectorsList.includes(user?.setor ?? "") || allowedUsersList.includes(userId)));

                            if (!canView && !(roleConfig?.sudo ?? false) && !(roleConfig?.can_create_form ?? false)) { // Admins podem ver
                                return null;
                            }
                        }
                    }
                }
            }

            return form;
        }),

    // Gerenciamento de visibilidade via role_config
    updateFormVisibility: protectedProcedure
        .input(z.object({
            userId: z.string(),
            formId: z.string(),
            action: z.enum(['show', 'hide', 'restrict_to_list']),
        }))
        .mutation(async ({ ctx, input }) => {
            const userId = ctx.auth.userId;
            // Authorization guard
            if (input.userId !== userId) {
                const caller = await ctx.db.user.findUnique({
                    where: { id: userId },
                    select: { role_config: true }
                });
                const roleConfig = caller?.role_config as RolesConfig | null;
                const isAdmin = (roleConfig?.sudo ?? false) || (roleConfig?.admin_pages?.includes("/admin") ?? false); // Simplified admin check

                if (!isAdmin) {
                    throw new TRPCError({
                        code: "FORBIDDEN",
                        message: "Você não tem permissão para alterar a visibilidade de outros usuários",
                    });
                }
            }
            const user = await ctx.db.user.findUnique({
                where: { id: input.userId },
                select: { role_config: true }
            });

            if (!user) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Usuário não encontrado' });
            }

            const currentConfig = (user.role_config as RolesConfig) || {
                sudo: false,
                admin_pages: [],
                can_create_form: false,
                can_create_event: false,
                can_create_flyer: false,
                can_create_booking: false,
                can_locate_cars: false,
            };

            const newConfig = { ...currentConfig };

            if (input.action === 'hide') {
                // Adicionar à lista de formulários ocultos
                const hiddenForms = newConfig.hidden_forms ?? [];
                if (!hiddenForms.includes(input.formId)) {
                    newConfig.hidden_forms = [...hiddenForms, input.formId];
                }
                // Remover da lista de visíveis se estiver lá
                if (newConfig.visible_forms) {
                    newConfig.visible_forms = newConfig.visible_forms.filter(id => id !== input.formId);
                }
            } else if (input.action === 'show') {
                // Remover da lista de ocultos
                if (newConfig.hidden_forms) {
                    newConfig.hidden_forms = newConfig.hidden_forms.filter(id => id !== input.formId);
                }
                // Se tem lista restritiva, adicionar à lista de visíveis
                if (newConfig.visible_forms && newConfig.visible_forms.length > 0) {
                    if (!newConfig.visible_forms.includes(input.formId)) {
                        newConfig.visible_forms = [...newConfig.visible_forms, input.formId];
                    }
                }
            } else if (input.action === 'restrict_to_list') {
                // Criar lista restritiva com apenas este formulário
                newConfig.visible_forms = [input.formId];
                // Remover da lista de ocultos se estiver lá
                if (newConfig.hidden_forms) {
                    newConfig.hidden_forms = newConfig.hidden_forms.filter(id => id !== input.formId);
                }
            }

            await ctx.db.user.update({
                where: { id: input.userId },
                data: { role_config: newConfig }
            });

            return { success: true };
        }),

    getUsersForFormVisibility: protectedProcedure
        .query(async ({ ctx }) => {
            const userId = ctx.auth.userId;
            // Check authorization
            const caller = await ctx.db.user.findUnique({
                where: { id: userId },
                select: { role_config: true, is_active: true }
            });
            const roleConfig = caller ? getEffectiveRoleConfig(caller) : null;
            const isAuthorized = (roleConfig?.sudo ?? false) || (roleConfig?.can_create_form ?? false) || (roleConfig?.admin_pages?.includes("/admin") ?? false);

            const users = await ctx.db.user.findMany({
                where: {
                    is_active: true,
                },
                select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    // Check permissions to include sensitive data
                    ...(isAuthorized ? {
                        email: true,
                        setor: true,
                        role_config: true,
                    } : {}),
                },
                orderBy: {
                    firstName: 'asc'
                }
            });

            return users.map(user => ({
                id: user.id,
                name: `${user.firstName} ${user.lastName}`.trim(),
                // Conditionally return sensitive fields
                ...(isAuthorized ? {
                    email: user.email,
                    setor: user.setor,
                    role_config: user.role_config as RolesConfig,
                } : {
                    email: undefined,
                    setor: undefined,
                    role_config: undefined, // Or omit entirely if type allows optional
                }),
            }));
        }),

    // Verificar se o usuário é owner de algum formulário
    isOwnerOfAnyForm: protectedProcedure
        .query(async ({ ctx }) => {
            const userId = ctx.auth.userId;

                // Buscar formulários onde o usuário é owner (criador ou está em ownerIds)
                const form = await ctx.db.form.findFirst({
                    where: {
                        OR: [
                            { userId: userId },
                            { ownerIds: { has: userId } }
                        ]
                    },
                    select: { id: true }
                });

                return !!form;
        }),
});