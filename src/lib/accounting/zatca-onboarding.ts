// ZATCA production-prep — onboarding transport (Financial Phase 18).
//
// Implements the two-step CSID onboarding flow documented by Microsoft's
// official Dynamics 365 integration guide:
//
//   1. Compliance CSID (CCSID):  POST {base}/compliance with { csr } +
//      headers OTP + Accept-Version: V2  →  { binarySecurityToken, secret,
//      requestID }. The CSID cert (base64) + secret are stored for later.
//   2. Production CSID (PCSID):  POST {base}/production/csids with
//      { compliance_request_id } + Authorization: Basic base64(csid:secret)
//      →  { binarySecurityToken, secret }.
//
// Like the transmission transport, this is config-gated: without
// ZATCA_API_BASE_URL it returns a sandbox mock so the seam is exercisable
// offline. NEVER points at the live ZATCA environment without real
// credentials (ZATCA-BOUNDARY.md §1/§5).
//
// Auth model (documented by the Qoyod sandbox guide + Fatoora community):
// the compliance step authenticates with the OTP header ONLY; the
// production-CSID step uses Basic auth built from the compliance CSID
// certificate + secret; the reporting/clearance APIs (zatca-transport.ts)
// use Basic auth from the PRODUCTION CSID certificate + secret. No Bearer
// API key anywhere.
//
// No ZATCA compliance is claimed (ZATCA-BOUNDARY.md §5).

import { getZatcaNetworkBase, type ZatcaEnvironment } from "./zatca-config"
import { zatcaCsrRequestPayload } from "./zatca-crypto"
import { readZatcaGatewayJson } from "./zatca-gateway-json"

export type CsidKind = "compliance" | "production"

export interface ComplianceCsidResponse {
  /** Base64 X.509 CSID certificate (binarySecurityToken). */
  csidBase64: string
  /** CSID secret — used with the cert for Basic auth + production requests. */
  secret: string
  /** Request ID — required for the production-CSID step. */
  requestId: string
  sandbox: boolean
}

export interface ProductionCsidResponse {
  /** Base64 X.509 production CSID certificate. */
  csidBase64: string
  /** Production CSID secret. */
  secret: string
  sandbox: boolean
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : "Unknown error"
}

async function requestCsid(url: string, headers: Record<string, string>, body: Record<string, string>) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 30_000)
  try {
    let response: Response
    try {
      response = await fetch(url, {
        method: "POST", redirect: "error", signal: controller.signal, cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json", "Accept-Version": "V2", ...headers },
        body: JSON.stringify(body),
      })
    } catch {
      throw new Error("ZATCA onboarding gateway unavailable")
    }
    if (!response.ok) throw new Error(`ZATCA onboarding error ${response.status}`)
    let parsed: unknown
    try {
      parsed = await readZatcaGatewayJson(response, 64 * 1024)
    } catch {
      throw new Error(controller.signal.aborted ? "ZATCA onboarding response timed out" : "Invalid ZATCA onboarding response")
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid ZATCA onboarding response")
    return parsed as Record<string, unknown>
  } finally {
    clearTimeout(timeout)
    controller.abort()
  }
}

/**
 * Step 1 — request the Compliance CSID (CCSID).
 * Real path (env-configured): POST {base}/compliance with the CSR body and
 * the OTP header from the Fatoora portal. Sandbox: deterministic mock.
 */
export async function requestComplianceCsid(input: {
  csr: string
  otp: string
  environment?: ZatcaEnvironment
}): Promise<ComplianceCsidResponse> {
  const base = getZatcaNetworkBase(input.environment)

  if (base) {
    const raw = await requestCsid(`${base}/compliance`, { OTP: input.otp }, { csr: zatcaCsrRequestPayload(input.csr) })
    const { binarySecurityToken: csidBase64, secret, requestID } = raw
    const requestId = typeof requestID === "string" ? requestID : Number.isSafeInteger(requestID) ? String(requestID) : ""
    if (typeof csidBase64 !== "string" || !csidBase64.trim() || typeof secret !== "string" || !secret.trim() || !requestId.trim()) {
      throw new Error("ZATCA onboarding error: response missing binarySecurityToken/secret/requestID")
    }
    return { csidBase64, secret, requestId, sandbox: false }
  }

  // ── Sandbox mock ──────────────────────────────────────────────────────
  // Deterministic per CSR so onboarding retries are stable offline.
  let h = 0x811c9dc5
  for (let i = 0; i < input.csr.length; i++) {
    h ^= input.csr.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  const digest = (h >>> 0).toString(16).padStart(8, "0")
  return {
    csidBase64: Buffer.from(`-----BEGIN CERTIFICATE-----\nMOCK-CSID-${digest}\n-----END CERTIFICATE-----`).toString("base64"),
    secret: `mock-secret-${digest}`,
    requestId: `mock-request-${digest}`,
    sandbox: true,
  }
}

/**
 * Step 2 — request the Production CSID (PCSID).
 * Real path: POST {base}/production/csids with { compliance_request_id } and
 * Basic auth from the compliance CSID cert + secret. Sandbox: deterministic.
 */
export async function requestProductionCsid(input: {
  complianceRequestId: string
  csidBase64: string
  csidSecret: string
  environment?: ZatcaEnvironment
}): Promise<ProductionCsidResponse> {
  const base = getZatcaNetworkBase(input.environment)

  if (base) {
    const auth = Buffer.from(`${input.csidBase64}:${input.csidSecret}`).toString("base64")
    const raw = await requestCsid(`${base}/production/csids`, { Authorization: `Basic ${auth}` }, {
      compliance_request_id: input.complianceRequestId,
    })
    const { binarySecurityToken: csidBase64, secret } = raw
    if (typeof csidBase64 !== "string" || !csidBase64.trim() || typeof secret !== "string" || !secret.trim()) {
      throw new Error("ZATCA onboarding error: response missing binarySecurityToken/secret")
    }
    return { csidBase64, secret, sandbox: false }
  }

  let h = 0x811c9dc5
  for (let i = 0; i < input.complianceRequestId.length; i++) {
    h ^= input.complianceRequestId.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  const digest = (h >>> 0).toString(16).padStart(8, "0")
  return {
    csidBase64: Buffer.from(`-----BEGIN CERTIFICATE-----\nMOCK-PCSID-${digest}\n-----END CERTIFICATE-----`).toString("base64"),
    secret: `mock-secret-${digest}`,
    sandbox: true,
  }
}

export { errorMessage }
