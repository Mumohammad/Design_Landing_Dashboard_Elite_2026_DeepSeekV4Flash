// LIVE checks against the public developer sandbox or authorized simulation.
// Generates a throwaway key and CSR, stamps test documents with the application
// signer, and exercises the selected test gateway. Simulation uses authorized
// registration details supplied by the operator. No database or production endpoint.
//   ZATCA_LIVE_SANDBOX=yes node scripts/verify-zatca-sandbox-live.mjs
//   ZATCA_LIVE_SIMULATION=yes node scripts/verify-zatca-sandbox-live.mjs --simulation
import fs from "node:fs"
import path from "node:path"
import { createHash, randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import ts from "typescript"

const simulation = process.argv.includes("--simulation")
const environment = simulation ? "simulation" : "sandbox"
const optIn = simulation ? "ZATCA_LIVE_SIMULATION" : "ZATCA_LIVE_SANDBOX"
if (process.env[optIn] !== "yes") throw new Error(`Set ${optIn}=yes to authorize the non-production test`)
const OTP = simulation ? process.env.ZATCA_SIMULATION_OTP : process.env.ZATCA_SANDBOX_OTP || "123345"
if (!/^\d{6}$/.test(OTP ?? "")) throw new Error("A six-digit onboarding OTP for the selected environment is required")

function simulationCompany() {
  try {
    const input = JSON.parse(process.env.ZATCA_SIMULATION_COMPANY ?? "")
    for (const party of [input.seller, input.buyer]) {
      for (const key of ["name", "address", "district", "city", "region"]) {
        if (typeof party[key] !== "string" || !party[key].trim()) throw new Error()
      }
      if (party.countryCode !== "SA" || !/^3\d{13}3$/.test(party.vatNumber) ||
          !/^\d{10}$/.test(party.crNumber) || !/^\d{4}$/.test(party.buildingNumber) ||
          !/^\d{4}$/.test(party.additionalNumber) || !/^\d{5}$/.test(party.postalCode)) throw new Error()
    }
    for (const key of ["commonName", "organizationUnit", "businessCategory"]) {
      if (typeof input[key] !== "string" || !input[key].trim()) throw new Error()
    }
    return input
  } catch { throw new Error("Authorized simulation seller, buyer and EGS details are required") }
}
const company = simulation ? simulationCompany() : null
process.env.ZATCA_MODE = environment
process.env.ZATCA_API_BASE_URL = `https://gw-fatoora.zatca.gov.sa/e-invoicing/${simulation ? "simulation" : "developer-portal"}`

const requireDependency = createRequire(import.meta.url)
const modules = new Map()
function loadModule(file) {
  file = path.resolve(file)
  if (modules.has(file)) return modules.get(file)
  const exports = {}; modules.set(file, exports)
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new Function("exports", "require", code)(exports, (name) => {
    if (["node:crypto", "node:zlib", "jsrsasign", "xml-crypto", "@xmldom/xmldom", "qrcode"].includes(name)) return requireDependency(name)
    if (name === "@/lib/logger") return { moduleLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) }
    if (!name.startsWith("./")) throw new Error(`Unexpected dependency ${name}`)
    return loadModule(path.resolve(path.dirname(file), name + ".ts"))
  })
  return exports
}
const { buildZatcaUblInvoice } = loadModule("src/lib/accounting/zatca-ubl.ts")
const { generateZatcaKeyPair, buildZatcaCsr, computeInvoiceHash } = loadModule("src/lib/accounting/zatca-crypto.ts")
const { requestComplianceCsid, requestProductionCsid } = loadModule("src/lib/accounting/zatca-onboarding.ts")
const { signZatcaInvoice } = loadModule("src/lib/accounting/zatca-signer.ts")
const { transmitToZatca } = loadModule("src/lib/accounting/zatca-transport.ts")

const vat = company?.seller.vatNumber ?? "399999999900003"
const prefix = simulation ? `SIM-${randomUUID().slice(0, 8)}` : "SBX"
const keyPair = generateZatcaKeyPair()
const csr = buildZatcaCsr({
  country: "SA", organizationUnit: company?.organizationUnit ?? "Riyadh Branch",
  organization: company?.seller.name ?? "Synthetic Sandbox Co", commonName: company?.commonName ?? "TST-886431145-399999999900003",
  serialNumber: "1-Elite|2-Dashboard|3-" + randomUUID(), uid: vat, title: "1100",
  registeredAddress: company
    ? [company.seller.buildingNumber, company.seller.address, company.seller.district, company.seller.city].join(" ")
    : "Riyadh",
  businessCategory: company?.businessCategory ?? "Logistics",
  certificateTemplate: simulation ? "PREZATCA-Code-Signing" : "TSTZATCA-Code-Signing",
}, keyPair)
const ccsid = await requestComplianceCsid({ csr, otp: OTP })
console.log(`PASS: ${environment} compliance CSID issued`)
const certificateBase64 = Buffer.from(ccsid.csidBase64, "base64").toString("utf8")
const credentials = { csidBase64: ccsid.csidBase64, secret: ccsid.secret }

const party = company?.seller ?? { name: "Synthetic Sandbox Co", vatNumber: vat, crNumber: "1010010000", address: "Synthetic Street", buildingNumber: "1234", additionalNumber: "1234", district: "Olaya", city: "Riyadh", region: "Riyadh", postalCode: "12345", countryCode: "SA" }
const genesis = Buffer.from(createHash("sha256").update("0").digest("hex"), "utf8").toString("base64")
let pih = genesis
const now = new Date(Date.now() + 3 * 3600_000).toISOString()
let failures = 0, counter = 0
const references = new Map()
async function submit({ kind, docType, pipeline, certificateBase64, credentials, label }) {
  counter++
  const uuid = randomUUID()
  const invoiceNumber = `${prefix}${simulation && pipeline !== "compliance" ? "-CORE" : ""}-${counter}`
  if (docType === "invoice") references.set(kind, invoiceNumber)
  const xml = buildZatcaUblInvoice({
    docType, invoiceKind: kind, invoiceNumber, uuid, invoiceCounter: counter, previousInvoiceHash: pih,
    issueDate: now.slice(0, 10), issueTime: now.slice(11, 19), deliveryDate: now.slice(0, 10), currency: "SAR", paymentMeansCode: "10",
    ...(docType !== "invoice" ? { referenceInvoiceNumber: references.get(kind), noteReason: "Synthetic adjustment" } : {}),
    seller: party, buyer: company?.buyer ?? { ...party, name: "Synthetic Buyer", vatNumber: "399999999800003" },
    lines: [{ line_no: 1, description: "Synthetic delivery", quantity: 1, unit_price: 100, amount: 100, vat_rate: 15, vat_amount: 15 }],
    subtotal: 100, discount: 0, vatAmount: 15, total: 115,
    qr: { sellerName: party.name, sellerVatNumber: vat, timestamp: now.slice(0, 19) + "Z", total: 115, vatAmount: 15 },
  })
  const signed = signZatcaInvoice({ environment, kind, unsignedXml: xml, credentials: { certificateBase64, privateKeyPem: keyPair.privateKeyPem }, signingTime: now.slice(0, 19) })
  const res = await transmitToZatca({ xml: signed.signedXml, pipeline, docRef: invoiceNumber, invoiceHash: signed.invoiceHash, uuid, credentials, environment })
  const v = res.raw.validationResults ?? { status: "n/a", warningMessages: [], errorMessages: [] }
  const ok = res.status === (kind === "standard" ? "cleared" : "reported")
  if (!ok) failures++
  console.log(`${ok ? "PASS" : "FAIL"}: [${label}] ${kind} ${docType} -> ${res.status} (validation ${v.status}; ${v.warningMessages.length} warnings, ${v.errorMessages.length} errors)`)
  if (!ok && simulation && pipeline !== "compliance") throw new Error("Simulation submission rejected; issuance sequence stopped")
  pih = computeInvoiceHash(signed.signedXml)
}
for (const kind of ["standard", "simplified"]) for (const docType of ["invoice", "credit_note", "debit_note"]) {
  await submit({ kind, docType, pipeline: "compliance", certificateBase64, credentials, label: "compliance" })
}

// Obtain a production-type CSID from the selected non-production gateway.
if (!failures) {
  const pcsid = await requestProductionCsid({ complianceRequestId: ccsid.requestId, csidBase64: ccsid.csidBase64, csidSecret: ccsid.secret })
  console.log(`PASS: ${environment} production-type CSID issued`)
  const pCredentials = { csidBase64: pcsid.csidBase64, secret: pcsid.secret }
  const pCertificate = Buffer.from(pcsid.csidBase64, "base64").toString("utf8")
  // The developer-portal gateway returns a fixed sample production certificate
  // that is not bound to this CSR's key. The signer must refuse it rather than
  // emit a signature that cannot verify; core clearance/reporting with a real,
  // key-bound production CSID is exercised only in the simulation portal.
  if (simulation) {
    counter = 0
    pih = genesis
    for (const kind of ["standard", "simplified"]) {
      const pipeline = kind === "standard" ? "clearance" : "reporting"
      for (const docType of ["invoice", "credit_note", "debit_note"]) {
        await submit({ kind, docType, pipeline, certificateBase64: pCertificate, credentials: pCredentials, label: pipeline })
      }
    }
  } else try {
    await submit({ kind: "standard", docType: "invoice", pipeline: "clearance", certificateBase64: pCertificate, credentials: pCredentials, label: "clearance" })
    await submit({ kind: "simplified", docType: "invoice", pipeline: "reporting", certificateBase64: pCertificate, credentials: pCredentials, label: "reporting" })
  } catch (error) {
    if (error?.code !== "KEY_MISMATCH") throw error
    console.log("PASS: signer refuses the developer-portal sample production certificate (KEY_MISMATCH guard); core clearance/reporting needs the simulation portal")
  }
}
console.log(`Completed ${environment} checks. Production onboarding and authority approval remain separate.`)
if (failures) process.exitCode = 1
