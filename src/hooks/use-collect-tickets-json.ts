"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { TicketJson } from "@/lib/form-json-export"
import { api, type RouterInputs } from "@/trpc/react"

type CollectTicketsFilters = Omit<RouterInputs["formResponse"]["exportJsonPage"], "cursor">

/**
 * Busca, página a página, todos os chamados de um formulário para exportação em JSON.
 * Só uma coleta roda por vez, e ela é interrompida por `cancel` ou ao desmontar o componente.
 */
export function useCollectTicketsJson() {
  const { mutateAsync } = api.formResponse.exportJsonPage.useMutation()
  const activeRunRef = useRef<symbol | null>(null)
  const [collectedCount, setCollectedCount] = useState<number | null>(null)

  useEffect(
    () => () => {
      activeRunRef.current = null
    },
    [],
  )

  const cancel = useCallback(() => {
    activeRunRef.current = null
    setCollectedCount(null)
  }, [])

  /** Retorna todos os chamados, ou `null` se foi interrompida ou já havia outra em andamento. */
  const collect = useCallback(
    async (filters: CollectTicketsFilters): Promise<TicketJson[] | null> => {
      if (activeRunRef.current) return null

      const run = Symbol("collect-tickets-json")
      const isActive = () => activeRunRef.current === run
      activeRunRef.current = run
      setCollectedCount(0)

      try {
        const tickets: TicketJson[] = []
        let cursor: string | undefined
        do {
          const page = await mutateAsync({ ...filters, cursor })
          if (!isActive()) return null
          tickets.push(...page.items)
          setCollectedCount(tickets.length)
          cursor = page.nextCursor ?? undefined
        } while (cursor)
        return tickets
      } catch (error) {
        if (!isActive()) return null
        throw error
      } finally {
        if (isActive()) cancel()
      }
    },
    [mutateAsync, cancel],
  )

  return { collect, cancel, collectedCount, isCollecting: collectedCount !== null }
}
