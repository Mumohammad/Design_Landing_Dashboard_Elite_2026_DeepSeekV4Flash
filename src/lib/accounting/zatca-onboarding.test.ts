// Financial Phase 18 — unit tests for the ZATCA onboarding transport
// (compliance CSID + production CSID). Sandbox-mock by default; the real
// POST paths are exercised against a mocked HTTP layer.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { requestComplianceCsid, requestProductionCsid } from "./zatca-onboarding"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("requestComplianceCsid (sandbox mode)", () => {
  it("returns a deterministic mock CSID + secret + requestId", async () => {
    const a = await requestComplianceCsid({ csr: "YWJj", otp: "123456" })
    const b = await requestComplianceCsid({ csr: "YWJj", otp: "123456" })
    expect(a.sandbox).toBe(true)
    expect(a.csidBase64).toBe(b.csidBase64)
    expect(a.requestId).toBe(b.requestId)
    expect(a.secret).toContain("mock-secret-")
  })

  it("produces different mocks for different CSRs", async () => {
    const a = await requestComplianceCsid({ csr: "AAAA", otp: "1" })
    const b = await requestComplianceCsid({ csr: "BBBB", otp: "1" })
    expect(a.requestId).not.toBe(b.requestId)
  })
})

describe("requestProductionCsid (sandbox mode)", () => {
  it("returns a deterministic mock PCSID + secret", async () => {
    const res = await requestProductionCsid({
      complianceRequestId: "mock-request-1234abcd",
      csidBase64: "MOCK",
      csidSecret: "mock-secret",
    })
    expect(res.sandbox).toBe(true)
    expect(res.secret).toContain("mock-secret-")
    expect(Buffer.from(res.csidBase64, "base64").toString()).toContain("MOCK-PCSID")
  })
})

describe("requestComplianceCsid (sandbox HTTP path)", () => {
  beforeEach(() => { vi.stubEnv("ZATCA_MODE", "sandbox") })
  it("POSTs the CSR to /compliance with OTP + Accept-Version headers and maps the response", async () => {
    vi.stubEnv("ZATCA_API_BASE_URL", "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal")
    const captured: { url: string; init: RequestInit } = { url: "", init: {} }
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        captured.url = url
        captured.init = init
        return Response.json({
            binarySecurityToken: "MOCK-CERT-BASE64",
            secret: "s3cr3t",
            requestID: 123,
        })
      })
    )

    const res = await requestComplianceCsid({ csr: "YWJj", otp: "654321" })
    expect(captured.url).toBe("https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal/compliance")
    expect(captured.init.method).toBe("POST")
    expect(captured.init.redirect).toBe("error")
    expect(captured.init.signal).toBeInstanceOf(AbortSignal)
    expect(JSON.parse(String(captured.init.body))).toEqual({
      csr: Buffer.from("-----BEGIN CERTIFICATE REQUEST-----\nYWJj\n-----END CERTIFICATE REQUEST-----\n").toString("base64"),
    })
    const h = captured.init.headers as Record<string, string>
    expect(h.OTP).toBe("654321")
    expect(h["Accept-Version"]).toBe("V2")
    expect(res.sandbox).toBe(false)
    expect(res.csidBase64).toBe("MOCK-CERT-BASE64")
    expect(res.secret).toBe("s3cr3t")
    expect(res.requestId).toBe("123")
  })

  it("returns only a generic status error on a non-OK response", async () => {
    vi.stubEnv("ZATCA_API_BASE_URL", "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal")
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 400, text: async () => "invalid csr" }))
    )
    await expect(requestComplianceCsid({ csr: "YWJj", otp: "1" })).rejects.toThrow(
      "ZATCA onboarding error 400"
    )
  })

  it.each([
    () => new Response("x".repeat(64 * 1024 + 1)),
    () => new Response('{"secret":"private-value"'),
    () => Response.json({ binarySecurityToken: {}, secret: "private-value", requestID: 1 }),
  ])("rejects invalid credential responses without leaking their body", async (respond) => {
    vi.stubEnv("ZATCA_API_BASE_URL", "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal")
    vi.stubGlobal("fetch", vi.fn(async () => respond()))
    const error = await requestComplianceCsid({ csr: "YWJj", otp: "123456" }).catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(Error)
    expect(String(error)).not.toContain("private-value")
  })
})

describe("requestProductionCsid (sandbox HTTP path)", () => {
  beforeEach(() => { vi.stubEnv("ZATCA_MODE", "sandbox") })
  it("POSTs compliance_request_id to /production/csids with Basic auth from the CCSID", async () => {
    vi.stubEnv("ZATCA_API_BASE_URL", "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal")
    const captured: { url: string; init: RequestInit } = { url: "", init: {} }
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        captured.url = url
        captured.init = init
        return Response.json({ binarySecurityToken: "PCSID-BASE64", secret: "p-secret" })
      })
    )

    const res = await requestProductionCsid({
      complianceRequestId: "req-123",
      csidBase64: "CCSID-B64",
      csidSecret: "c-secret",
    })
    expect(captured.url).toBe("https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal/production/csids")
    expect(captured.init.redirect).toBe("error")
    expect(captured.init.signal).toBeInstanceOf(AbortSignal)
    expect(JSON.parse(String(captured.init.body))).toEqual({ compliance_request_id: "req-123" })
    const h = captured.init.headers as Record<string, string>
    expect(h.Authorization).toBe(`Basic ${Buffer.from("CCSID-B64:c-secret").toString("base64")}`)
    expect(res.sandbox).toBe(false)
    expect(res.csidBase64).toBe("PCSID-BASE64")
    expect(res.secret).toBe("p-secret")
  })
})
