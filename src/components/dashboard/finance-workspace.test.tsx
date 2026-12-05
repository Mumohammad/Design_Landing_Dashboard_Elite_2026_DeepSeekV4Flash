import { renderToString } from "react-dom/server"
import { expect, it } from "vitest"
import { Tabs, TabsTrigger } from "@/components/ui/tabs"
import { FinanceTabsList } from "./finance-workspace"

it("keeps server-rendered finance tabs inert until their controls hydrate", () => {
  const html = renderToString(
    <Tabs defaultValue="journal" dir="rtl">
      <FinanceTabsList activeValue="journal" label="عمليات المحاسبة">
        <TabsTrigger value="accounts">دليل الحسابات</TabsTrigger>
      </FinanceTabsList>
    </Tabs>,
  )

  expect(html).toMatch(/<div\b[^>]*\brole="tablist"[^>]*\binert=""/)
  expect(html).toContain("دليل الحسابات")
})
