import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { transmitToZatca, isSandboxTransport, _sandboxUuid } from "./zatca-transport"
import { computeInvoiceHash } from "./zatca-crypto"

beforeEach(() => {
  for (const name of ["ZATCA_API_BASE_URL", "ZATCA_CSID_CERT", "ZATCA_CSID_SECRET", "ZATCA_CSID_PRIVATE_KEY", "ZATCA_MODE", "ZATCA_PRODUCTION_ENABLED"]) vi.stubEnv(name, "")
  vi.stubEnv("ZATCA_MODE", "mock")
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

const input = { xml: "<Invoice/>", pipeline: "reporting" as const, docRef: "SYNTHETIC-INV-1" }

describe("offline mock", () => {
  it.each(["reporting", "clearance"] as const)("explicitly marks %s responses as unvalidated mocks", async (pipeline) => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    const response = await transmitToZatca({ ...input, pipeline })
    expect(response.status).toBe(pipeline === "reporting" ? "reported" : "cleared")
    expect(response.uuid).toMatch(/^[0-9a-f-]{36}$/)
    expect(response.raw.sandbox).toBe(true)
    expect(response.raw.validationResults).toEqual({ status: "NOT_VALIDATED", warnings: [] })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(isSandboxTransport()).toBe(true)
  })

  it("has stable development identifiers without implying real idempotency", async () => {
    expect((await transmitToZatca(input)).uuid).toBe((await transmitToZatca(input)).uuid)
    expect(_sandboxUuid("INV-A")).not.toBe(_sandboxUuid("INV-B"))
  })

  it("credentials alone cannot turn a mock into networking", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    expect((await transmitToZatca({ ...input, credentials: { csidBase64: "SYNTHETIC-CERT", secret: "SYNTHETIC-SECRET" } })).raw.sandbox).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("non-production gateway submission", () => {
  const signedXml = "<Invoice><ext:UBLExtensions><ds:SignatureValue>x</ds:SignatureValue></ext:UBLExtensions></Invoice>"
  const signed = { ...input, xml: signedXml, invoiceHash: "z5F9qsS6oWyDhehD8u8S0DaxV+2CUiUz9Y+UsR61JgQ=", uuid: "8e6000cf-1a98-4174-b3e7-b5d5954bc10d", credentials: { csidBase64: "VE9LRU4=", secret: "SYNTHETIC-SECRET" } }
  function sandbox() {
    vi.stubEnv("ZATCA_MODE", "sandbox")
    vi.stubEnv("ZATCA_API_BASE_URL", "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal")
  }

  it("refuses unsigned XML before touching credentials or the network", async () => {
    sandbox()
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    const credentials = { get csidBase64(): string { throw new Error("Credential should not be accessed") }, secret: "SYNTHETIC-SECRET" }
    await expect(transmitToZatca({ ...input, credentials })).rejects.toThrow("NOT_SIGNED")
    await expect(transmitToZatca({ ...signed, uuid: "nope" })).rejects.toThrow("NOT_SIGNED")
    expect(fetchMock).not.toHaveBeenCalled()
    expect(isSandboxTransport()).toBe(false)
  })

  it("requires CSID credentials", async () => {
    sandbox()
    await expect(transmitToZatca({ ...signed, credentials: undefined })).rejects.toThrow("CREDENTIALS")
  })

  it("posts the official JSON envelope and maps REPORTED from the body", async () => {
    sandbox()
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ validationResults: { status: "WARNING", warningMessages: [{ code: "BR-KSA-08", message: "warn" }], errorMessages: [] }, reportingStatus: "REPORTED" }), { status: 202 }))
    vi.stubGlobal("fetch", fetchMock)
    const response = await transmitToZatca(signed)
    expect(response.status).toBe("reported")
    expect(response.raw.validationResults).toMatchObject({ status: "WARNING", warningMessages: [{ code: "BR-KSA-08" }] })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal/invoices/reporting/single")
    const headers = init.headers as Record<string, string>
    expect(headers["Accept-Version"]).toBe("V2")
    expect(headers["Clearance-Status"]).toBe("0")
    expect(headers.Authorization).toBe(`Basic ${Buffer.from("VE9LRU4=:SYNTHETIC-SECRET").toString("base64")}`)
    expect(JSON.parse(String(init.body))).toEqual({ invoiceHash: signed.invoiceHash, uuid: signed.uuid, invoice: Buffer.from(signedXml).toString("base64") })
  })

  it("aborts when the gateway sends headers but stalls while sending the response body", async () => {
    sandbox()
    vi.useFakeTimers()
    let responseSignal: AbortSignal | null | undefined
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      responseSignal = init.signal
      return new Response(new ReadableStream({
        start(controller) {
          responseSignal?.addEventListener("abort", () => controller.error(new Error("synthetic cancelled body")), { once: true })
        },
      }))
    }))
    try {
      const result = transmitToZatca({ ...signed, timeoutMs: 100 }).catch((error: unknown) => error)
      await vi.advanceTimersByTimeAsync(100)
      expect(responseSignal?.aborted).toBe(true)
      expect(await result).toMatchObject({ code: "NETWORK", httpStatus: 200 })
    } finally {
      vi.useRealTimers()
    }
  })

  it("rejects an oversized streamed response without waiting for the remaining body", async () => {
    sandbox()
    let signal: AbortSignal | null | undefined
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      signal = init.signal
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(4 * 1024 * 1024))
          controller.enqueue(new Uint8Array(1))
        },
      }))
    }))
    await expect(transmitToZatca(signed)).rejects.toMatchObject({ code: "PROTOCOL", httpStatus: 200 })
    expect(signal?.aborted).toBe(true)
  })

  it("rejects invalid UTF-8 in the gateway envelope", async () => {
    sandbox()
    vi.stubGlobal("fetch", vi.fn(async () => new Response(Uint8Array.from([0xff, 0xfe]))))
    await expect(transmitToZatca(signed)).rejects.toMatchObject({ code: "PROTOCOL", httpStatus: 200 })
  })

  it("uses clearance and compliance endpoints and never trusts HTTP 2xx alone", async () => {
    sandbox()
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ validationResults: { status: "PASS" }, clearanceStatus: "NOT_CLEARED" }), { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)
    expect((await transmitToZatca({ ...signed, pipeline: "clearance" })).status).toBe("rejected")
    expect((fetchMock.mock.calls as unknown as [string][])[0][0]).toMatch(/\/invoices\/clearance\/single$/)
    fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ validationResults: { status: "PASS" }, reportingStatus: "REPORTED" }), { status: 200 }))
    expect((await transmitToZatca({ ...signed, pipeline: "compliance" })).status).toBe("reported")
    expect((fetchMock.mock.calls as unknown as [string][])[1][0]).toMatch(/\/compliance\/invoices$/)
  })

  it("rejects validation errors and maps gateway faults without echoing bodies", async () => {
    sandbox()
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ validationResults: { status: "ERROR", errorMessages: [{ code: "invalid-signature" }] }, reportingStatus: "NOT_REPORTED" }), { status: 400 })))
    expect((await transmitToZatca(signed)).status).toBe("rejected")
    vi.stubGlobal("fetch", vi.fn(async () => new Response("SECRET BODY", { status: 401 })))
    await expect(transmitToZatca(signed)).rejects.toThrow("UNAUTHORIZED")
    vi.stubGlobal("fetch", vi.fn(async () => new Response("SECRET BODY", { status: 503 })))
    await expect(transmitToZatca(signed)).rejects.not.toThrow("SECRET")
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline") }))
    await expect(transmitToZatca(signed)).rejects.toThrow("NETWORK")
  })

  it.each([
    {},
    { validationResults: { status: "UNKNOWN" } },
    { validationResults: { status: "PASS", errorMessages: [{ code: "invalid" }] } },
    { validationResults: { status: "PASS" }, clearanceStatus: "CLEARED" },
  ])("keeps ambiguous reporting validation recoverable: %j", async (body) => {
    sandbox()
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...body, reportingStatus: "REPORTED" })))
    await expect(transmitToZatca(signed)).rejects.toMatchObject({ code: "PROTOCOL", httpStatus: 200 })
  })

  it("treats a success HTTP response without an authority outcome as a protocol failure", async () => {
    sandbox()
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ validationResults: { status: "PASS" } }, { status: 202 })))
    await expect(transmitToZatca(signed)).rejects.toMatchObject({ code: "PROTOCOL", httpStatus: 202 })
  })

  it("does not treat a conflict as rejection of the original document", async () => {
    sandbox()
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      validationResults: { status: "ERROR" }, reportingStatus: "NOT_REPORTED",
    }, { status: 409 })))
    await expect(transmitToZatca(signed)).rejects.toMatchObject({ code: "PROTOCOL", httpStatus: 409 })
  })

  it.each([400, 409])("rejects a success body with contradictory HTTP %s", async (status) => {
    sandbox()
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      validationResults: { status: "PASS" }, reportingStatus: "REPORTED",
    }, { status })))
    await expect(transmitToZatca(signed)).rejects.toMatchObject({ code: "PROTOCOL", httpStatus: status })
  })

  it.each([undefined, "a==="])("requires a canonical clearance artifact: %j", async (clearedInvoice) => {
    sandbox()
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      validationResults: { status: "PASS" }, clearanceStatus: "CLEARED", clearedInvoice,
    })))
    await expect(transmitToZatca({ ...signed, pipeline: "clearance" })).rejects.toMatchObject({ code: "PROTOCOL" })
  })

  const clearedDocument = (id: string, stamp = "") =>
    `<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">${stamp}<cbc:ID>${id}</cbc:ID><cbc:UUID>${signed.uuid}</cbc:UUID></Invoice>`
  const qrReference = (hash: Buffer) => {
    const data = Buffer.concat(Array.from({ length: 8 }, (_, index) => {
      const value = index === 5 ? hash : Buffer.from("fixture")
      return Buffer.concat([Buffer.from([index + 1, value.length]), value])
    })).toString("base64")
    return `<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject>${data}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`
  }

  it.each(["base64", "ascii"] as const)("retains a clearance artifact with a matching QR digest encoded as %s", async (encoding) => {
    sandbox()
    const invoiceHash = computeInvoiceHash(clearedDocument("INV-1"))
    const clearedInvoice = Buffer.from(clearedDocument("INV-1", "<ext:UBLExtensions/>" + qrReference(Buffer.from(invoiceHash, encoding)))).toString("base64")
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      validationResults: { status: "PASS" }, clearanceStatus: "CLEARED", clearedInvoice,
    })))
    expect(await transmitToZatca({
      ...signed, pipeline: "clearance", invoiceHash,
    })).toMatchObject({
      status: "cleared", clearedInvoice,
    })
  })

  it.each(["missing", "mismatched", "duplicate"])("rejects %s QR even when the cleared XML hash matches", async (condition) => {
    sandbox()
    const invoiceHash = computeInvoiceHash(clearedDocument("INV-1"))
    const reference = qrReference(Buffer.from(invoiceHash, "base64"))
    const stamp = condition === "duplicate" ? reference.repeat(2) : condition === "mismatched" ? qrReference(Buffer.alloc(32)) : ""
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      validationResults: { status: "PASS" }, clearanceStatus: "CLEARED",
      clearedInvoice: Buffer.from(clearedDocument("INV-1", stamp)).toString("base64"),
    })))
    await expect(transmitToZatca({ ...signed, pipeline: "clearance", invoiceHash })).rejects.toMatchObject({ code: "PROTOCOL" })
  })

  it.each([
    Buffer.from(clearedDocument("OTHER-INVOICE")),
    Buffer.from("<Invoice/>"),
    Buffer.from([0xff, 0xfe]),
  ])("rejects mismatched or invalid cleared XML", async (artifact) => {
    sandbox()
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      validationResults: { status: "PASS" }, clearanceStatus: "CLEARED", clearedInvoice: artifact.toString("base64"),
    })))
    await expect(transmitToZatca({
      ...signed, pipeline: "clearance", invoiceHash: computeInvoiceHash(clearedDocument("INV-1")),
    })).rejects.toMatchObject({ code: "PROTOCOL" })
  })
})

describe("configuration fails closed", () => {
  it("rejects a gateway in mock mode rather than returning simulated success", async () => {
    vi.stubEnv("ZATCA_API_BASE_URL", "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal")
    await expect(transmitToZatca(input)).rejects.toThrow("requires explicit ZATCA_MODE")
    expect(isSandboxTransport()).toBe(false)
  })

  it("keeps production blocked even with the operator flag", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("ZATCA_MODE", "production")
    await expect(transmitToZatca({ ...input, environment: "production" })).rejects.toThrow("ZATCA_PRODUCTION_ENABLED")
    vi.stubEnv("ZATCA_PRODUCTION_ENABLED", "true")
    await expect(transmitToZatca({ ...input, environment: "production" })).rejects.toThrow("independent authority acceptance")
    expect(isSandboxTransport()).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("still rejects unsigned documents before contacting the simulation gateway", async () => {
    vi.stubEnv("ZATCA_MODE", "simulation")
    vi.stubEnv("ZATCA_API_BASE_URL", "https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation")
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    await expect(transmitToZatca({ ...input, environment: "simulation" })).rejects.toThrow("NOT_SIGNED")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("missing sandbox configuration is an error, not an offline mock", async () => {
    vi.stubEnv("ZATCA_MODE", "sandbox")
    await expect(transmitToZatca(input)).rejects.toThrow("requires an official gateway URL")
    expect(isSandboxTransport()).toBe(false)
  })
})
