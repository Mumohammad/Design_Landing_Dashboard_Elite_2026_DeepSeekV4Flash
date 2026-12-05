"use client"

import Link from "next/link"
import { BookOpenText, ReceiptText, Wallet } from "lucide-react"
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react"
import { TabsList } from "@/components/ui/tabs"
import { useTranslation } from "@/hooks/use-translation"
import { cn } from "@/lib/utils"

const modules = [
  { id: "accounting", href: "/accounting", english: "Accounting", arabic: "المحاسبة", icon: BookOpenText },
  { id: "payroll", href: "/payroll", english: "Payroll", arabic: "الرواتب", icon: Wallet },
  { id: "invoices", href: "/invoices", english: "Invoices", arabic: "الفواتير", icon: ReceiptText },
] as const

type FinanceModule = (typeof modules)[number]["id"]

const subscribeToHydration = () => () => {}

export function FinanceWorkspace({
  active,
  children,
}: {
  active: FinanceModule
  children: ReactNode
}) {
  const { locale } = useTranslation()
  const ar = locale === "ar"

  return (
    <section dir={ar ? "rtl" : "ltr"} className={cn(
        "min-w-0 space-y-5 pb-5 pt-4 sm:space-y-6",
        "[&_[data-slot=module-kpi-value]]:break-words [&_[data-slot=module-kpi-value]]:tracking-tight",
        "sm:[&_[data-slot=module-kpi-value]]:text-3xl",
      )}>
      <nav
        aria-label={ar ? "أقسام المالية" : "Finance modules"}
        className="grid grid-cols-3 rounded-lg border border-border bg-card p-1 sm:w-fit sm:min-w-96"
      >
        {modules.map(({ id, href, english, arabic, icon: Icon }) => (
          <Link
            key={id}
            href={href}
            aria-current={id === active ? "page" : undefined}
            className={cn(
              "flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-md px-2 text-sm font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4",
              id === active
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon aria-hidden="true" className="hidden size-4 shrink-0 min-[360px]:block" />
            {ar ? arabic : english}
          </Link>
        ))}
      </nav>
      {children}
    </section>
  )
}

export function FinanceTabsList({
  activeValue,
  label,
  children,
}: {
  activeValue: string
  label: string
  children: ReactNode
}) {
  const listRef = useRef<HTMLDivElement>(null)
  // Radix selects on mousedown, which can arrive before React attaches handlers.
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false)

  useEffect(() => {
    const list = listRef.current
    if (!list) return

    const revealSelection = () => {
      const selected = list.querySelector('[role="tab"][aria-selected="true"]')
      if (!selected || list.scrollWidth <= list.clientWidth) return

      const viewport = list.getBoundingClientRect()
      const tab = selected.getBoundingClientRect()
      if (tab.left < viewport.left) list.scrollBy({ left: tab.left - viewport.left })
      else if (tab.right > viewport.right) list.scrollBy({ left: tab.right - viewport.right })
    }

    revealSelection()
    const observer = new ResizeObserver(revealSelection)
    observer.observe(list)
    return () => observer.disconnect()
  }, [activeValue])

  return (
    <TabsList
      ref={listRef}
      inert={!hydrated}
      aria-label={label}
      className="h-auto w-full min-w-0 gap-1 rounded-none border-b border-border bg-transparent px-0 pb-2 sm:flex-wrap"
    >
      {children}
    </TabsList>
  )
}

export const financeTabClass =
  "h-10 gap-2 rounded-md px-3 hover:bg-muted/60 data-[state=active]:bg-muted data-[state=active]:text-foreground"
