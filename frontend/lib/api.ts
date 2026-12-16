// ============================================================================
//  API client. Types mirror the backend DTOs EXACTLY (ASP.NET serializes record
//  properties to camelCase). Calls go to /api/* which next.config.js proxies to
//  the backend — so the browser never hits CORS and the wiring "just works".
// ============================================================================

export interface PagedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

// Mirrors backend PropertyDto(Id, Name, Address, Units, Occupied, MonthlyRentKes)
export interface Property {
  id: string;
  name: string;
  address: string | null;
  units: number;
  occupied: number;
  managerName: string | null;
  managerUserId: string | null;
  monthlyRentKes: number;
}

// Mirrors backend TenantDto(Id, FullName, Phone, Email, ScorePct, UnitNumber)
export interface Tenant {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  scorePct: number | null;
  unitNumber: string | null;  leaseId: string | null;
  kycVerified: number;
  kycTotal: number;
  /** Same number as the tenant's statement balance (positive = owes). */
  balanceKes: number;
}

// Mirrors backend PaymentDto(Id, TenantName, UnitNumber, Channel, Amount, PaidAt, Reference, Status)
export interface Payment {
  id: string;
  tenantName: string;
  unitNumber: string;
  channel: string;
  amount: number;
  paidAt: string;
  reference: string;
  status: string;
}

export interface Dashboard {
  properties: number;
  units: number;
  occupied: number;
  occupancyPct: number;
  tenants: number;
  collectedThisMonthKes: number;
  openExpensesKes: number;
}

export interface AccountingSummary {
  month: string;
  collectedThisMonthKes: number;
  reversedThisMonthKes: number;
  netCollectedKes: number;
  unmatchedCount: number;
  postedExpensesKes: number;
  draftExpensesKes: number;
  netPositionKes: number;
  vat: { taxableKes: number; vatKes: number; rate: number };
  paymentsThisMonth: number;
}

export interface ReconItem {
  id: string;
  tenantName: string;
  unitNumber: string;
  channel: string;
  amount: number;
  reference: string;
  paidAt: string;
  status: string;
}

export interface TrendMonth { label: string; amountKes: number; }
export interface ArrearsRow {
  tenantName: string; unit: string;
  expectedKes: number; paidKes: number; outstandingKes: number; monthsBehind: number;
}
export interface EtimsLogRow {
  id: string; invoiceNumber: string; controlCode: string; buyerName: string;
  totalKes: number; vatKes: number; issuedAt: string; simulated: boolean;
}

export interface TenantLease {
  id: string; unit: string; property: string;
  rentAmount: number; startDate: string; endDate: string; occupancy: string;
}
export interface TenantPayment {
  id: string; amount: number; channel: string; reference: string; paidAt: string; isReversed: boolean;
}
export interface TenantMe {
  name: string; phone: string;
  lease: TenantLease | null;
  rentKes: number; balanceKes: number; isPaidUp: boolean; daysToDue: number;
  payments: TenantPayment[];
}

export interface OwnerUnit {
  id: string; unitNumber: string; property: string;
  rentKes: number; serviceChargeKes: number; occupied: boolean; tenantName: string | null;
}
export interface OwnerStatementRow {
  id: string; unitNumber: string; tenantName: string; channel: string;
  amount: number; reference: string; paidAt: string; isReversed: boolean;
}
export interface ManagerRow { id: string; name: string; email: string; }
export interface CompanySettingsDto {
  exists: boolean; companyName: string; billingCycleDay: number; gracePeriodDays: number;
  penaltyType: string; penaltyValue: number; vatRatePct: number;
  mpesaPaybill: string | null; whatsAppNumber: string | null;
  smsSenderId: string | null; emailFrom: string | null; smsReceiptsEnabled: boolean;
  mpesaTill?: string | null; cashOfficeNote?: string | null;
  waterRatePerUnitKes: number;
}
export interface VacancyRow { id: string; unitNumber: string; property: string; block: string | null; bedrooms: number; rentKes: number; }
export interface BrokerRow2 { id: string; name: string; phone: string; commissionPct: number; earnedKes: number; pendingKes: number; }
export interface LeadRow {
  id: string; prospectName: string; prospectPhone: string; status: string; createdAt: string;
  unitNumber: string; property: string; rentKes: number; brokerName: string | null;
}
export interface MoveOutPreview {
  tenantName: string; unitNumber: string; depositsHeldKes: number;
  deposits: { depositType: string; amount: number }[];
  outstandingKes: number; refundKes: number; shortfallKes: number;
}
export interface OutboundMsg { id: string; channel: string; to: string; body: string; context: string; status: string; createdAt: string; }
export interface CompanyChoice { id: string; name: string; role: string; }

export interface QueuedTx {
  id: string; transId: string; amount: number; msisdn: string;
  billRefNumber: string; payerName: string; receivedAt: string;
}
export interface AssignmentRow { propertyId: string; propertyName: string; managerUserId: string | null; managerName: string | null; }

export interface OwnerMe {
  name: string; homeCurrency: string; indicativeKesPerHome: number; month: string;
  units: OwnerUnit[]; occupancy: { occupied: number; total: number };
  rentRollKes: number; vacancyLossKes: number;
  grossCollectedKes: number; waterPassThroughKes: number; ownerGrossKes: number; managementFeeKes: number;
  netPayoutKes: number; netPayoutHome: number | null;
  statement: OwnerStatementRow[];
}

export interface OpsUnit {
  id: string; unitNumber: string; property: string; rentKes: number; bedrooms: number;
  occupied: boolean; block: string | null; tenantName: string | null; ownerName: string | null; leaseEnds: string | null;
}
export interface OpsAttention { kind: string; text: string; href: string; }
export interface FixItem {
  id: string; title: string; category: string; status: string; vendorName: string | null; createdAt: string;
}
export interface StaffFixItem extends FixItem {
  tenantName: string; unitNumber: string; description: string | null;
}
export interface NoticeItem {
  id: string; title: string; body: string; postedBy: string; createdAt: string;
}

export interface WorkOrder {
  id: string; tenantName: string; unitNumber: string; category: string; title: string; description: string | null;
  status: string; priority: string; vendorName: string | null; vendorId: string | null;
  createdAt: string; slaDueAt: string | null; scheduledAt: string | null; resolvedAt: string | null; closedAt: string | null;
  quotedCostKes: number | null; actualCostKes: number | null; resolutionNote: string | null; internalNote: string | null;
  overdue: boolean; hoursLeft: number | null;
}

export interface ReportRow {
  tenantName: string; unitNumber: string; phone: string; period: string;
  billedKes: number; paidKes: number; balanceKes: number;
}
export interface ReportTotals { billed: number; paid: number; balance: number; }
export interface CombinedRow {
  tenantName: string; unitNumber: string; phone: string; period: string;
  rentBilled: number; rentPaid: number; scBilled: number; scPaid: number;
  waterBilled: number; waterPaid: number; penaltyKes: number; balanceKes: number;
}
export interface RevenueMonth { label: string; rentKes: number; scKes: number; waterKes: number; collectedKes: number; }
export interface OccMonth { label: string; pct: number; }
export interface Defaulter { tenantName: string; unitNumber: string; arrearsKes: number; daysOverdue: number; }
export interface ChannelSlice { channel: string; totalKes: number; count: number; }
export interface ScoreRow {
  tenantName: string; unitNumber: string; totalInvoices: number; onTimeCount: number;
  overdueCount: number; outstandingKes: number; paymentRatePct: number; risk: string;
}

export interface EscalationItem {
  level: number; stage: string; action: string;
  tenantName: string; tenantRecordId: string; unitNumber: string; period: string;
  balanceKes: number; daysOverdue: number;
}
export interface Ops {
  kpis: { properties: number; units: number; occupied: number; occupancyPct: number; collectedThisMonthKes: number; vacancyLossKes: number };
  board: OpsUnit[];
  attention: OpsAttention[];
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`/api${path}`, { cache: "no-store" });
  if (res.status === 401) { redirectToLogin(); throw new Error("Not signed in."); }
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
  return res.json();
}

async function send(method: string, path: string, body?: object) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) { redirectToLogin(); throw new Error("Not signed in."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? data.reason ?? `${method} ${path} failed`), { code: data.code, options: data.options, status: res.status });
  return data;
}

// On an expired/missing session the API returns 401 — send the user to log in.
function redirectToLogin() {
  if (typeof window !== "undefined" && window.location.pathname !== "/login") {
    window.location.href = "/login";
  }
}

export const api = {
  dashboard: () => get<Dashboard>("/dashboard"),
  accountingSummary: () => get<AccountingSummary>("/accounting/summary"),
  reconciliation: () => get<{ items: ReconItem[]; needsReview: number }>("/accounting/reconciliation"),
  trend: () => get<{ months: TrendMonth[] }>("/accounting/trend"),
  arrears: () => get<{ rows: ArrearsRow[]; totalArrearsKes: number }>("/accounting/arrears"),
  etimsLog: () => get<{ items: EtimsLogRow[] }>("/accounting/etims-log"),
  matchPayment: (id: string) => send("POST", `/accounting/payments/${id}/match`),
  recordPayment: (b: { tenantName: string; unitNumber: string; amountKes: number; channel: string; reference?: string; paidAt?: string; tenantId?: string; unitId?: string }) =>
    send("POST", "/accounting/record-payment", b),
  paymentChannels: () => get<{ items: string[] }>("/accounting/payment-channels"),
  paymentClaims: (status: "Pending" | "All" = "Pending") => get<{
    items: { id: string; tenantRecordId: string; tenantName: string; unitNumber: string; amountKes: number; channel: string; reference: string;
      paidAt: string; note: string | null; status: string; createdAt: string; reviewedBy: string | null; reviewedAt: string | null; rejectReason: string | null }[];
    pending: number; pendingKes: number;
  }>(`/accounting/payment-claims?status=${status}`),
  confirmClaim: (id: string) => send("POST", `/accounting/payment-claims/${id}/confirm`) as Promise<{ message: string }>,
  rejectClaim: (id: string, reason: string) => send("POST", `/accounting/payment-claims/${id}/reject`, { reason }) as Promise<{ message: string }>,
  orphanedPayments: () => get<{
    items: { paymentId: string; paidAt: string; amountKes: number; channel: string; reference: string;
             slipName: string; slipUnit: string; matchTenantId: string | null; matchTenantName: string | null;
             confidence: "Confident" | "Review" | "Ambiguous" | "Unresolved"; why: string }[];
    totalKes: number; confident: number; needsHuman: number;
  }>("/accounting/orphaned-payments"),
  repairOrphans: () => send("POST", "/accounting/orphaned-payments/repair", {}) as Promise<{ repaired: number; message: string }>,
  assignOrphan: (paymentId: string, tenantRecordId: string) =>
    send("POST", `/accounting/orphaned-payments/${paymentId}/assign`, { tenantRecordId }) as Promise<{ message: string }>,
  issueEtimsLogged: (b: { paymentId: string; amountKes: number; buyerName: string; description: string }) =>
    send("POST", "/accounting/etims", b),
  properties: () => get<PagedResult<Property>>("/properties?pageSize=500"),
  tenantStatement: (tenantId: string) => get<{
    tenantId: string; tenantName: string; unitNumber: string | null; phone: string | null;
    totalBilledKes: number; totalPaidKes: number; balanceKes: number; depositsHeldKes: number;
    byCharge: { chargeType: string; billedKes: number; paidKes: number; balanceKes: number; label?: string }[];
    ledger: { date: string; kind: string; detail: string; chargeKes: number; paymentKes: number; runningKes: number }[];
    deposits: { depositType: string; amountKes: number; status: string; note: string | null }[];
  }>(`/statement/${tenantId}`),
  propertyDetail: (id: string) => get<{
    id: string; name: string; address: string | null; managerName: string | null;
    unitCount: number; occupied: number; vacant: number; occupancyPct: number;
    potentialRentKes: number; contractedRentKes: number;
    units: { id: string; unitNumber: string; bedrooms: number; rentKes: number; serviceChargeKes: number; occupied: boolean; tenantName: string | null; tenantId: string | null; ownerName: string | null; ownerId: string | null }[];
    owners: { id: string; fullName: string; units: number }[];
  }>(`/properties/${id}/detail`),
  createProperty: (b: { name: string; address?: string }) => send("POST", "/properties", b),
  createUnit: (b: { propertyId: string; unitNumber: string; bedrooms: number; rentKes: number; serviceChargeKes: number; depositKes: number }) => send("POST", "/units", b),
  addMaintenancePhoto: (requestId: string, b: { photoUrl: string; stage: string }) => send("POST", `/maintenance/${requestId}/photos`, b),
  deleteProperty: (id: string) => send("DELETE", `/properties/${id}`),
  tenants: (o: { search?: string; filter?: "owing" | "kyc" | "nolease" | ""; page?: number; pageSize?: number } = {}) => {
    const qs = new URLSearchParams();
    if (o.search) qs.set("search", o.search);
    if (o.filter) qs.set("filter", o.filter);
    if (o.page) qs.set("page", String(o.page));
    if (o.pageSize) qs.set("pageSize", String(o.pageSize));
    const q = qs.toString();
    return get<PagedResult<Tenant>>(`/tenants${q ? `?${q}` : ""}`);
  },
  createTenant: (b: { fullName: string; phone: string; email?: string }) => send("POST", "/tenants", b),
  payments: (pageSize = 500) => get<PagedResult<Payment>>(`/payments?pageSize=${pageSize}`),
  reversePayment: (id: string, reason: string) => send("POST", `/payments/${id}/reverse`, { reason }),
  issueEtims: (b: { amountKes: number; buyerName: string; description: string }) => send("POST", "/kra/invoice", b),
  portalMe: () => get<TenantMe>("/portal/me"),
  myStatement: () => get<{
    tenantId: string; tenantName: string; unitNumber: string | null; phone: string | null;
    totalBilledKes: number; totalPaidKes: number; balanceKes: number; depositsHeldKes: number;
    byCharge: { chargeType: string; billedKes: number; paidKes: number; balanceKes: number; label?: string }[];
    ledger: { date: string; kind: string; detail: string; chargeKes: number; paymentKes: number; runningKes: number }[];
    deposits: { depositType: string; amountKes: number; status: string; note: string | null }[];
  }>("/portal/statement"),
  myLease: () => get<{
    hasLease: boolean;
    tenant?: { fullName: string; phone: string; email: string | null; nationalId: string | null };
    managedBy?: string; property?: string | null; propertyAddress?: string | null; unitNumber?: string | null;
    bedrooms?: number; occupancyLabel?: string;
    startDate?: string; endDate?: string; daysRemaining?: number; progressPct?: number;
    rentKes?: number; serviceChargeKes?: number; depositKes?: number;
    billingCycleDay?: number; gracePeriodDays?: number; penaltyType?: string; penaltyValue?: number;
  }>("/portal/lease"),
  // renewal + contact (tenant portal side)
  requestRenewal: (requestedMonths: number, note?: string) => send("POST", "/portal/renewal", { requestedMonths, note }),
  myRenewals: () => get<{ items: { id: string; requestedMonths: number; status: string; tenantNote: string | null; staffNote: string | null; createdAt: string; currentEndDate: string }[] }>("/portal/renewals"),
  sendManagerMessage: (subject: string, body: string) => send("POST", "/portal/messages", { subject, body }),
  myManagerMessages: () => get<{ items: { id: string; subject: string; body: string; status: string; staffReply: string | null; repliedAt: string | null; createdAt: string }[] }>("/portal/messages"),
  // renewal + messages (staff side)
  staffRenewals: (status?: string) => get<{ items: { id: string; tenantName: string; unitNumber: string; requestedMonths: number; status: string; tenantNote: string | null; staffNote: string | null; createdAt: string; currentEndDate: string; proposedEndDate: string; leaseId: string }[]; pending: number }>(`/tenant-requests/renewals${status ? `?status=${status}` : ""}`),
  approveRenewal: (id: string, staffNote?: string) => send("POST", `/tenant-requests/renewals/${id}/approve`, { staffNote }),
  declineRenewal: (id: string, staffNote?: string) => send("POST", `/tenant-requests/renewals/${id}/decline`, { staffNote }),
  staffMessages: (status?: string) => get<{ items: { id: string; tenantName: string; unitNumber: string; subject: string; body: string; status: string; staffReply: string | null; repliedBy: string | null; repliedAt: string | null; createdAt: string }[]; open: number }>(`/tenant-requests/messages${status ? `?status=${status}` : ""}`),
  replyToMessage: (id: string, reply: string) => send("POST", `/tenant-requests/messages/${id}/reply`, { reply }),
  closeMessage: (id: string) => send("POST", `/tenant-requests/messages/${id}/close`, {}),
  portalPay: (amountKes: number) => send("POST", "/portal/pay", { amountKes }),
  howToPay: () => get<{ companyName: string; till: string | null; paybill: string | null; accountRef: string | null; cashNote: string | null; channels: string[] }>("/portal/how-to-pay"),
  submitPaymentClaim: (b: { amountKes: number; channel: string; reference?: string; paidAt?: string; note?: string }) =>
    send("POST", "/portal/payment-claims", b) as Promise<{ id: string; message: string }>,
  myPaymentClaims: () => get<{ items: { id: string; amountKes: number; channel: string; reference: string; paidAt: string; status: "Pending" | "Confirmed" | "Rejected"; rejectReason: string | null; createdAt: string }[] }>("/portal/payment-claims"),
  ownerMe: () => get<OwnerMe>("/owner-portal/me"),
  ownerMaintenance: () => get<{
    open: { unitNumber: string; title: string; category: string; status: string; priority: string; createdAt: string }[];
    recent: { unitNumber: string; title: string; category: string; completedAt: string; costKes: number; resolutionNote: string | null }[];
  }>("/owner-portal/maintenance"),
  ops: () => get<Ops>("/dashboard/ops"),
  portalFixes: () => get<{ items: FixItem[] }>("/portal/maintenance"),
  portalReport: (b: { title: string; category: string; description?: string }) =>
    send("POST", "/portal/maintenance", b),
  fixes: () => get<{ items: StaffFixItem[]; open: number }>("/maintenance"),
  fixAssign: (id: string, vendorName: string) => send("POST", `/maintenance/${id}/assign`, { vendorName }),
  fixDone: (id: string) => send("POST", `/maintenance/${id}/done`),
  vendors: () => get<PagedResult<{ id: string; name: string; trades: string }>>("/vendors?pageSize=500"),
  portalNotices: () => get<{ items: NoticeItem[] }>("/portal/notices"),
  notices: () => get<{ items: NoticeItem[] }>("/notices"),
  noticeCreate: (b: { title: string; body: string }) => send("POST", "/notices", b),
  noticeDelete: (id: string) => send("DELETE", `/notices/${id}`),
  reportMonthly: (type: "rent" | "service-charge" | "water", q: string) =>
    get<{ rows: ReportRow[]; totals: ReportTotals }>(`/reports/monthly/${type}?${q}`),
  reportCombined: (q: string) =>
    get<{ rows: CombinedRow[]; totals: ReportTotals }>(`/reports/monthly/combined?${q}`),
  runBilling: () => send("POST", "/automation/run-billing"),
  applyPenalties: () => send("POST", "/automation/apply-penalties"),
  escalateDebt: () => send("POST", "/automation/escalate-debt") as Promise<{ message: string; items: EscalationItem[] }>,
  generateReceipts: () => send("POST", "/automation/generate-receipts"),
  revenueTrend: () => get<{ months: RevenueMonth[] }>("/analytics/revenue-trend"),
  occupancyTrend: () => get<{ months: OccMonth[] }>("/analytics/occupancy-trend"),
  topDefaulters: () => get<{ rows: Defaulter[] }>("/analytics/top-defaulters"),
  paymentMethods: () => get<{ rows: ChannelSlice[] }>("/analytics/payment-methods"),
  managerAssignments: () => get<{ items: AssignmentRow[] }>("/manager-assignments"),
  managersList: () => get<{ items: ManagerRow[] }>("/manager-assignments/managers"),
  assignManager: (propertyId: string, managerUserId: string) =>
    send("POST", "/manager-assignments", { propertyId, managerUserId }),
  settings: () => get<CompanySettingsDto>("/settings"),
  saveSettings: (b: Omit<CompanySettingsDto, "exists">) => send("PUT", "/settings", b),
  c2bSimulate: (b: { amountKes: number; billRefNumber: string; phone: string; payerName: string }) =>
    send("POST", "/mpesa/c2b-simulate", b),
  mpesaQueue: () => get<{ items: QueuedTx[] }>("/accounting/mpesa-queue"),
  mpesaMatch: (transactionId: string, tenantRecordId: string) =>
    send("POST", "/accounting/mpesa-queue/match", { transactionId, tenantRecordId }),
  vacancies: () => get<{ items: VacancyRow[] }>("/leasing/vacancies"),
  brokers: () => get<{ items: BrokerRow2[] }>("/leasing/brokers"),
  addBroker: (b: { name: string; phone: string; commissionPct: number }) => send("POST", "/leasing/brokers", b),
  leads: () => get<{ items: LeadRow[] }>("/leasing/leads"),
  addLead: (b: { unitId: string; prospectName: string; prospectPhone: string; brokerId?: string }) => send("POST", "/leasing/leads", b),
  convertLead: (id: string, terms?: { startDate?: string; months?: number; rentKes?: number; depositKes?: number }) => send("POST", `/leasing/leads/${id}/convert`, terms ?? {}),
  loseLead: (id: string) => send("POST", `/leasing/leads/${id}/lost`),
  moveOutPreview: (leaseId: string) => get<MoveOutPreview>(`/leases/${leaseId}/move-out-preview`),
  moveOut: (leaseId: string) => send("POST", `/leases/${leaseId}/move-out`),
  approveEviction: (tenantRecordId: string) => send("POST", "/automation/approve-eviction", { tenantRecordId }),
  messages: () => get<{ items: OutboundMsg[] }>("/messages"),
  unitsList: () => get<PagedResult<{ id: string; unitNumber: string; propertyName: string; propertyId: string; bedrooms: number; rentKes: number; status: string }>>("/units?pageSize=500"),
  ownersList: () => get<PagedResult<{ id: string; fullName: string; phone: string; email: string | null; homeCurrency: string; units: number }>>("/owners?pageSize=500"),
  ownerDetail: (id: string) => get<{
    id: string; fullName: string; phone: string; email: string | null; kraPin: string | null; homeCurrency: string;
    unitCount: number; occupied: number; vacant: number; occupancyPct: number;
    potentialRentKes: number; contractedRentKes: number; collectedThisMonthKes: number;
    units: { id: string; propertyName: string; unitNumber: string; bedrooms: number; rentKes: number; occupied: boolean; tenantName: string | null; tenantId: string | null }[];
    payouts: { period: string; grossKes: number; feeKes: number; netKes: number; status: string }[];
  }>(`/owners/${id}/detail`),
  setUnitOwner: (unitId: string, ownerId: string | null) => send("PUT", `/units/${unitId}/owner`, { ownerId }),
  createOwner: (b: { fullName: string; phone?: string; email?: string; kraPin?: string; homeCurrency?: string }) => send("POST", "/owners", b),
  updateOwner: (id: string, b: { fullName: string; phone?: string; email?: string; kraPin?: string; homeCurrency?: string }) => send("PUT", `/owners/${id}`, b),
  deleteOwner: (id: string) => send("DELETE", `/owners/${id}`),
  invoicesList: () => get<PagedResult<{ id: string; unitNumber: string; tenantName: string; period: string; totalKes: number; balanceKes: number }>>("/invoices?take=200").catch(() => ({ items: [], total: 0, page: 1, take: 200 })),
  inspections: () => get<{ items: { id: string; unitNumber: string; type: string; scheduledFor: string; status: string; findings: string | null }[] }>("/inspections"),
  addInspection: (b: { unitId: string; type: string; scheduledFor: string }) => send("POST", "/inspections", b),
  completeInspection: (id: string, findings: string) => send("POST", `/inspections/${id}/complete`, { findings }),
  keys: () => get<{ items: { id: string; unitNumber: string; keyLabel: string; holderName: string; status: string; issuedAt: string; returnedAt: string | null }[] }>("/key-register"),
  issueKey: (b: { unitId: string; keyLabel: string; holderName: string }) => send("POST", "/key-register", b),
  returnKey: (id: string) => send("POST", `/key-register/${id}/return`),
  guarantors: (tenantId: string) => get<{ items: { id: string; fullName: string; phone: string; nationalId: string | null; employerName: string | null; isVerified: boolean }[] }>(`/tenants/${tenantId}/guarantors`),
  addGuarantor: (tenantId: string, b: { fullName: string; phone: string; nationalId?: string; employerName?: string }) => send("POST", `/tenants/${tenantId}/guarantors`, b),
  verifyGuarantor: (tenantId: string, id: string) => send("POST", `/tenants/${tenantId}/guarantors/${id}/verify`),
  creditNotes: () => get<{ items: { id: string; unit: string; amount: number; reason: string; createdAt: string }[] }>("/credit-notes"),
  addCreditNote: (b: { invoiceId: string; amount: number; reason: string }) => send("POST", "/credit-notes", b),
  ownerPayouts: () => get<{ items: { id: string; owner: string; period: string; grossKes: number; feeKes: number; netKes: number; status: string }[] }>("/owner-payouts"),
  computePayout: (b: { ownerId: string; period: string }) => send("POST", "/owner-payouts/compute", b),
  approvePayout: (id: string) => send("POST", `/owner-payouts/${id}/approve`),
  markPayoutPaid: (id: string) => send("POST", `/owner-payouts/${id}/mark-paid`),
  blacklist: () => get<{ items: { id: string; fullName: string; phone: string; reason: string; createdAt: string }[] }>("/blacklist"),
  addBlacklist: (b: { fullName: string; phone: string; reason: string }) => send("POST", "/blacklist", b),
  removeBlacklist: (id: string) => send("DELETE", `/blacklist/${id}`),
  insurance: () => get<{ items: { id: string; propertyId: string; insurer: string; policyNumber: string; premiumKes: number; expiresAt: string }[] }>("/property-finance/insurance"),
  budgets: () => get<{ items: { id: string; propertyId: string; year: number; annualBudgetKes: number; notes: string | null }[] }>("/property-finance/budgets"),
  addInsurance: (b: { propertyId: string; insurer: string; policyNumber: string; premiumKes: number; expiresAt: string }) => send("POST", "/property-finance/insurance", b),
  addBudget: (b: { propertyId: string; year: number; annualBudgetKes: number; notes?: string }) => send("POST", "/property-finance/budgets", b),
  noticeTemplates: () => get<{ items: { id: string; name: string; body: string }[] }>("/notice-templates"),
  addNoticeTemplate: (b: { name: string; body: string }) => send("POST", "/notice-templates", b),
  addVacancy: (b: { unitId: string; askingRent: number; availableFrom: string }) => send("POST", "/vacancies", b),
  assignVacancyBroker: (id: string, brokerId: string) => send("POST", `/vacancies/${id}/assign-broker`, { brokerId }),
  addChargeType: (b: { name: string; code: string; isRecurring: boolean; defaultAmount: number; isVatApplicable: boolean }) => send("POST", "/charge-types", b),
  deleteChargeType: (id: string) => send("DELETE", `/charge-types/${id}`),
  guarantorsFor: (tenantRecordId: string) => get<{ items: { id: string; fullName: string; phone: string; nationalId: string | null; employerName: string | null; isVerified: boolean }[] }>(`/tenants/${tenantRecordId}/guarantors`),
  addGuarantorFor: (tenantRecordId: string, b: { fullName: string; phone: string; nationalId?: string; employerName?: string }) => send("POST", `/tenants/${tenantRecordId}/guarantors`, b),
  verifyGuarantorFor: (tenantRecordId: string, id: string) => send("POST", `/tenants/${tenantRecordId}/guarantors/${id}/verify`),
  deleteGuarantorFor: (tenantRecordId: string, id: string) => send("DELETE", `/tenants/${tenantRecordId}/guarantors/${id}`),
  kycFor: (tenantRecordId: string) => get<{ items: { id: string; docType: string; fileName: string; status: string; uploadedAt: string }[] }>(`/kyc/tenant/${tenantRecordId}`),
  addKyc: (b: { tenantRecordId: string; docType: string; fileName: string }) => send("POST", "/kyc", b),
  verifyKyc: (id: string) => send("POST", `/kyc/${id}/verify`),
  documentsFor: (entityType: string, entityId: string) => get<{ items: { id: string; fileName: string; url: string; uploadedAt: string }[] }>(`/documents/${entityType}/${entityId}`),
  addDocument: (b: { entityType: string; entityId: string; fileName: string; url: string }) => send("POST", "/documents", b),
  deleteDocument: (id: string) => send("DELETE", `/documents/${id}`),
  expenses: (search?: string) => get<{ items: { id: string; description: string; category: string; amount: number; incurredAt: string; status: string; propertyId: string | null; propertyName: string | null }[]; total: number }>(`/expenses?pageSize=500${search ? `&search=${encodeURIComponent(search)}` : ""}`),
  addExpense: (b: { description: string; category?: string; amountKes: number; propertyId?: string; incurredAt?: string }) => send("POST", "/expenses", b),
  postExpenses: (ids: string[]) => send("POST", "/expenses/post", { ids }) as Promise<{ posted: number; skipped: number; message: string }>,
  deleteExpense: (id: string) => send("DELETE", `/expenses/${id}`),
  signupPlans: () => get<{ items: { code: string; name: string; priceKes: number; unitLimit: number | null }[] }>("/signup/plans"),
  signup: (b: { companyName: string; adminName: string; email: string; password: string; planCode: string }) => send("POST", "/signup", b),
  invites: () => get<{ items: { id: string; email: string; fullName: string; role: string; expiresAt: string; token: string }[] }>("/invites"),
  createInvite: (b: { email: string; fullName: string; role: string }) => send("POST", "/invites", b),
  acceptInvite: (b: { token: string; password: string }) => send("POST", "/invites/accept", b),
  subscription: () => get<{ exists: boolean; plan: string; planCode: string; priceKes: number; status: string; trialEndsAt: string | null; currentPeriodEnd: string | null; unitsUsed: number; unitLimit: number | null; atLimit: boolean; locked: boolean; lockReason: string | null; daysLeft: number | null; paybill: string | null; paybillAccount: string; pendingReference: string | null; pendingSince: string | null }>("/subscription"),
  claimSubscriptionPayment: (reference: string) => send("POST", "/subscription/payment", { reference }),
  platformConfirmPayment: (id: string) => send("POST", `/platform/companies/${id}/confirm-payment`),
  changePlan: (planCode: string) => send("POST", "/subscription/change-plan", { planCode }),
  ownerTaxSummary: (ownerId: string, period?: string) => get<{ ownerName: string; period: string; grossRentKes: number; kraPin: string | null; isResident: boolean; mri: { rate: number; taxKes: number; inRegime: boolean; note: string }; withholding: { rate: number; withheldKes: number; isFinalTax: boolean }; filingDueDate: string; disclaimer: string }>(`/tax/owners/${ownerId}/summary${period ? `?period=${period}` : ""}`),
  buildMriReturn: (ownerId: string, period: string) => send("POST", `/tax/owners/${ownerId}/mri-return`, { period }),
  mriReturns: () => get<{ items: { id: string; owner: string; period: string; grossRentKes: number; taxKes: number; netPayableKes: number; dueDate: string; status: string }[] }>("/tax/mri-returns"),
  markMriFiled: (id: string) => send("POST", `/tax/mri-returns/${id}/mark-filed`),
  consentFor: (subjectType: string, subjectId: string) => get<{ items: { id: string; consentGiven: boolean; consentedAt: string; method: string; scopeText: string }[] }>(`/consent/${subjectType}/${subjectId}`),
  recordConsent: (b: { subjectType: string; subjectId: string; method: string; scopeText: string }) => send("POST", "/consent", b),
  usersList: () => get<{ id: string; fullName: string; email: string; role: string; status: string; lastLoginAt: string | null }[]>("/users"),
  changeRole: (id: string, role: string) => send("POST", `/users/${id}/role`, { role }),
  changeStatus: (id: string, status: string) => send("POST", `/users/${id}/status`, { status }),
  newLeaseOptions: () => get<{ tenants: { id: string; fullName: string }[]; units: { id: string; label: string; rentAmount: number }[] }>("/leases/new-options"),
  createLease: (b: { tenantId: string; unitId: string; startDate: string; endDate: string; rentKes: number; depositKes: number; utilityDepositKes?: number; occupancyType: string }) => send("POST", "/leases", b),
  waterBoard: () => get<{ period: string; defaultRateKes: number; items: { unitId: string; unitNumber: string; property: string; occupied: boolean; lastReading: number | null; lastPeriod: string | null; thisPeriodReading: number | null; thisPeriodConsumption: number | null; rateKes: number }[] }>("/water-readings"),
  recordWaterReading: (b: { unitId: string; currentReading: number; ratePerUnitKes?: number }) => send("POST", "/water-readings", b),
  rentReview: (leaseId: string, b: { newRentKes: number; reason: string }) => send("POST", `/leases/${leaseId}/rent`, b),
  persistAllocations: () => send("POST", "/automation/persist-allocations"),
  platformCompanies: () => get<{ items: { id: string; name: string; isActive: boolean; createdAt: string; plan: string; priceKes: number; subscriptionStatus: string; pendingPayment: string | null; properties: number; units: number; adminEmail: string | null }[] }>("/platform/companies"),
  platformCompany: (id: string) => get<{ id: string; name: string; isActive: boolean; createdAt: string; plan: string; planCode: string | null; priceKes: number; unitLimit: number | null; status: string; trialEndsAt: string | null; currentPeriodEnd: string | null; paymentReference: string | null; paymentClaimedAt: string | null; totalUnits: number; occupiedUnits: number; properties: { id: string; name: string; address: string | null; units: number; occupied: number }[]; users: { fullName: string; email: string; role: string; status: string; lastLoginAt: string | null }[] }>(`/platform/companies/${id}`),
  platformChangePlan: (id: string, planCode: string) => send("POST", `/platform/companies/${id}/plan`, { planCode }),
  platformAudit: () => get<{ items: { id: string; actor: string; action: string; detail: string | null; createdAt: string }[] }>("/platform/audit"),
  platformPlans: () => get<{ items: { id: string; code: string; name: string; priceKes: number; unitLimit: number | null; companies: number; mrrKes: number }[] }>("/platform/plans"),
  createPlan: (b: { code: string; name: string; priceKes: number; unitLimit: number | null }) => send("POST", "/platform/plans", b),
  updatePlan: (id: string, b: { code: string; name: string; priceKes: number; unitLimit: number | null }) => send("POST", `/platform/plans/${id}`, b),
  deletePlan: (id: string) => send("POST", `/platform/plans/${id}/delete`),
  platformTeam: () => get<{ items: { id: string; fullName: string; email: string; status: string; lastLoginAt: string | null }[] }>("/platform/team"),
  addTeamMember: (b: { fullName: string; email: string }) => send("POST", "/platform/team", b),
  toggleTeamMember: (id: string) => send("POST", `/platform/team/${id}/toggle`),
  platformRevenue: () => get<{ mrrKes: number; arrKes: number; byPlan: { plan: string; priceKes: number; companies: number; activeCompanies: number; mrrKes: number }[]; trialsEnding: { company: string; endsAt: string | null; plan: string }[]; attention: { company: string; status: string; plan: string }[]; suspended: { company: string }[] }>("/platform/revenue"),
  platformHealth: () => get<{ serverTimeUtc: string; environment: string; database: string; volumes: Record<string, number>; readiness: { company: string; mpesa: boolean; whatsApp: boolean; etims: boolean; billingDay: number }[] }>("/platform/health"),
  platformMetrics: () => get<{ companies: number; activeSubscriptions: number; totalUnits: number; mrrKes: number }>("/platform/metrics"),
  provisionCompany: (b: { companyName: string; adminName: string; adminEmail: string; planCode: string }) => send("POST", "/platform/companies", b),
  toggleCompany: (id: string) => send("POST", `/platform/companies/${id}/toggle-active`),
  escalations: () => get<{ items: { id: string; level: number; stage: string; balanceKes: number; daysOverdue: number; tenantName: string; tenantRecordId: string }[] }>("/automation/escalations"),
  // ── accounting export ──
  // ── period close ──
  periods: () => get<{
    rows: { year: number; month: number; label: string; status: string; entries: number; postedKes: number;
            closedBy: string | null; closedAt: string | null; note: string | null;
            reopenedBy: string | null; reopenReason: string | null }[];
    closedCount: number;
  }>("/ledger/periods"),
  closePeriod: (year: number, month: number, note?: string) => send("POST", "/ledger/periods/close", { year, month, note }),
  reopenPeriod: (year: number, month: number, reason: string) => send("POST", "/ledger/periods/reopen", { year, month, reason }),

  exportPreview: (from?: string, to?: string) => {
    const p = new URLSearchParams();
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    return get<{
      from: string | null; to: string | null; accounts: number; entries: number; lines: number;
      totalDebits: number; totalCredits: number; balanced: boolean; earliest: string | null; latest: string | null;
    }>(`/export/accounting/preview?${p.toString()}`);
  },
  // Direct download URLs — an <a href> streams the file as an attachment.
  exportUrl: (fmt: "quickbooks-iif" | "journal-csv" | "workbook-xlsx", from?: string, to?: string) => {
    const p = new URLSearchParams();
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    const qs = p.toString();
    return `/api/export/accounting/${fmt}${qs ? `?${qs}` : ""}`;
  },

  // ── work orders (maintenance) ──
  workorders: (q?: { status?: string; priority?: string }) => {
    const p = new URLSearchParams();
    if (q?.status && q.status !== "all") p.set("status", q.status);
    if (q?.priority && q.priority !== "all") p.set("priority", q.priority);
    return get<{
      items: WorkOrder[];
      summary: { open: number; unassigned: number; overdue: number; awaitingClose: number; emergencies: number };
    }>(`/workorders?${p.toString()}`);
  },
  woTriage: (id: string, b: { priority: string; vendorId?: string; quotedCostKes?: number; scheduledAt?: string; internalNote?: string }) => send("POST", `/workorders/${id}/triage`, b),
  woStart: (id: string) => send("POST", `/workorders/${id}/start`),
  woResolve: (id: string, b: { resolutionNote: string; actualCostKes?: number }) => send("POST", `/workorders/${id}/resolve`, b),
  woClose: (id: string, b: { actualCostKes?: number; rating?: number; raiseExpense?: boolean }) => send("POST", `/workorders/${id}/close`, b),
  woCancel: (id: string, reason: string) => send("POST", `/workorders/${id}/cancel`, { reason }),
  woVendorQueue: (vendorId: string) => get<{ items: WorkOrder[] }>(`/workorders/vendor/${vendorId}`),

  // ── receivables & rent roll ──
  agedReceivables: (propertyId?: string) => get<{
    asOf: string;
    rows: { tenantId: string; tenant: string; unit: string; current: number; d0_30: number; d31_60: number; d61_90: number; d90_plus: number; totalKes: number; oldestDays: number }[];
    totals: { current: number; d0_30: number; d31_60: number; d61_90: number; d90_plus: number; totalKes: number; tenantsOwing: number };
  }>(`/receivables/aged${propertyId ? `?propertyId=${propertyId}` : ""}`),
  remindArrears: (tenantIds: string[], message?: string) =>
    send("POST", "/receivables/remind", { tenantIds, message }) as Promise<{
      sent: number; skippedNoBalance: number; skippedNoPhone: number; skippedOutOfScope: number;
      failed: number; message: string;
    }>,
  rentRoll: (propertyId?: string) => get<{
    rows: { property: string; unit: string; bedrooms: number; status: string; tenant: string | null; contractedRentKes: number; serviceChargeKes: number; balanceKes: number; leaseEnds: string | null }[];
    summary: { units: number; occupied: number; vacant: number; occupancyPct: number; potentialRentKes: number; contractedRentKes: number; outstandingKes: number };
  }>(`/receivables/rent-roll${propertyId ? `?propertyId=${propertyId}` : ""}`),
  // ── messaging ──
  outbox: (q?: { channel?: string; status?: string }) => {
    const p = new URLSearchParams();
    if (q?.channel && q.channel !== "all") p.set("channel", q.channel);
    if (q?.status && q.status !== "all") p.set("status", q.status);
    return get<{
      items: { id: string; channel: string; to: string; subject: string | null; body: string; purpose: string; context: string; status: string; provider: string | null; providerRef: string | null; error: string | null; attempts: number; costKes: number; createdAt: string; sentAt: string | null }[];
      summary: { total: number; sent: number; simulated: number; failed: number; queued: number; sms: number; email: number; costThisMonthKes: number };
      providers: { smsLive: boolean; emailLive: boolean };
    }>(`/messages?${p.toString()}`);
  },
  retryMessage: (id: string) => send("POST", `/messages/${id}/retry`),
  retryFailedMessages: () => send("POST", "/messages/retry-failed"),
  testMessage: (b: { channel: string; to: string; body?: string }) => send("POST", "/messages/test", b),
  // ── files ──
  filesFor: (entityKind: string, entityId: string) => get<{ items: { id: string; fileName: string; category: string; contentType: string; sizeBytes: number; uploadedBy: string; uploadedAt: string }[] }>(`/files?entityKind=${entityKind}&entityId=${entityId}`),
  uploadFile: (b: { entityKind: string; entityId: string; category: string; fileName: string; contentType: string; base64: string }) => send("POST", "/files", b),
  deleteFile: (id: string) => send("POST", `/files/${id}/delete`),
  // ── ledger ──
  ledgerAccounts: () => get<{ items: { id: string; code: string; name: string; type: string; isSystem: boolean; debits: number; credits: number; balanceKes: number; entries: number }[] }>("/ledger/accounts"),
  ledgerRebuild: () => send("POST", "/ledger/rebuild"),
  ledgerJournal: (accountCode?: string) => get<{ items: { id: string; date: string; memo: string; reference: string | null; source: string; postedBy: string; totalKes: number; isReversal: boolean; isReversed: boolean; lines: { account: string; code: string; debit: number; credit: number; memo: string | null }[] }[] }>(`/ledger/journal${accountCode ? `?accountCode=${accountCode}` : ""}`),
  reverseJournal: (id: string, reason: string, date?: string) =>
    send("POST", `/ledger/journal/${id}/reverse`, { reason, date }) as Promise<{ message: string }>,
  postJournal: (b: { date?: string; memo: string; reference?: string; lines: { accountCode: string; debit: number; credit: number; propertyId?: string; memo?: string }[] }) => send("POST", "/ledger/journal", b),
  trialBalance: (asOf?: string) => get<{ rows: { code: string; name: string; type: string; debits: number; credits: number }[]; totalDebits: number; totalCredits: number; balanced: boolean; differenceKes: number }>(`/ledger/trial-balance${asOf ? `?asOf=${asOf}` : ""}`),
  pnl: (q?: { from?: string; to?: string; propertyId?: string; ownerId?: string }) => {
    const p = new URLSearchParams();
    if (q?.from) p.set("from", q.from); if (q?.to) p.set("to", q.to);
    if (q?.propertyId) p.set("propertyId", q.propertyId); if (q?.ownerId) p.set("ownerId", q.ownerId);
    return get<{ from: string; to: string; scope: string; basis: string | null; income: { code: string; name: string; amountKes: number }[]; expenses: { code: string; name: string; amountKes: number }[]; totalIncomeKes: number; totalExpensesKes: number; netKes: number; marginPct: number }>(`/ledger/pnl?${p.toString()}`);
  },
  balanceSheet: () => get<{ asOf: string; assets: { code: string; name: string; amountKes: number }[]; totalAssetsKes: number; liabilities: { code: string; name: string; amountKes: number }[]; totalLiabilitiesKes: number; equityKes: number; retainedProfitKes: number; checkKes: number; balanced: boolean }>("/ledger/balance-sheet"),
  // ── bank reconciliation ──
  bankBoard: (status?: string) => get<{ items: { id: string; date: string; description: string; reference: string; amountKes: number; direction: string; status: string; matchNote: string | null; payment: { tenantName: string; unitNumber: string; reference: string; amountKes: number } | null }[]; summary: { lines: number; matched: number; unmatched: number; ignored: number; bankInKes: number; recordedKes: number; varianceKes: number; unexplainedKes: number; unbackedPayments: number } }>(`/bank${status ? `?status=${status}` : ""}`),
  bankImport: (items: { date: string; description: string; reference: string; amount: number; direction: string }[]) => send("POST", "/bank/import", { items }),
  bankAutoMatch: () => send("POST", "/bank/auto-match"),
  bankCandidates: (id: string) => get<{ items: { id: string; tenantName: string; unitNumber: string; reference: string; amountKes: number; paidAt: string; deltaKes: number; daysApart: number }[] }>(`/bank/${id}/candidates`),
  bankMatch: (id: string, paymentId: string) => send("POST", `/bank/${id}/match`, { paymentId }),
  bankIgnore: (id: string, reason: string) => send("POST", `/bank/${id}/ignore`, { reason }),
  bankUnmatch: (id: string) => send("POST", `/bank/${id}/unmatch`),
  search: (q: string) => get<{ items: { kind: string; title: string; subtitle: string; href: string }[] }>(`/search?q=${encodeURIComponent(q)}`),
  directorPortfolio: () => get<{ items: { id: string; name: string; address: string | null; units: number; occupied: number; occupancyPct: number; rentRollKes: number; openMaintenance: number; directors: string[] }[] }>("/director/portfolio"),
  directorAssignments: () => get<{ directors: { id: string; fullName: string }[]; properties: { id: string; name: string }[]; items: { id: string; directorUserId: string; propertyId: string; director: string; property: string }[] }>("/director/assignments"),
  assignDirector: (b: { directorUserId: string; propertyId: string }) => send("POST", "/director/assignments", b),
  removeDirectorAssignment: (id: string) => send("POST", `/director/assignments/${id}/remove`),
  bulkProperties: (items: { name: string; address?: string }[]) => send("POST", "/properties/bulk", { items }),
  bulkUnits: (items: { propertyName: string; unitNumber: string; bedrooms: number; rentKes: number; serviceChargeKes: number; depositKes: number }[]) => send("POST", "/units/bulk", { items }),
  brokerMe: () => get<{ name: string; commissionPct: number; vacancies: { id: string; unitId: string; unitNumber: string; property: string; bedrooms: number; askingRent: number }[]; leads: { id: string; prospectName: string; prospectPhone: string; status: string; unitNumber: string }[]; earnedKes: number; pendingKes: number }>("/broker-portal/me"),
  brokerSubmitLead: (b: { unitId: string; prospectName: string; prospectPhone: string }) => send("POST", "/broker-portal/leads", b),
  leasesExpiring: (days = 60) => get<{ items: { id: string; tenantName: string; unitNumber: string; endDate: string; rentKes: number; daysLeft: number }[] }>(`/leases/expiring?days=${days}`),
  renewLease: (id: string, b: { months: number; newRentKes?: number }) => send("POST", `/leases/${id}/renew`, b),
  notifications: () => get<{ count: number; items: { severity: string; title: string; detail: string; href: string }[] }>("/notifications"),
  bulkWaterReadings: (items: { unitId?: string; unitNumber?: string; currentReading: number }[]) => send("POST", "/water-readings/bulk", { items }),
  auditLogs: (search?: string) => get<{ items: { id: string; actor: string; action: string; entityType: string; detail: string | null; createdAt: string }[] }>(`/audit-logs${search ? `?search=${encodeURIComponent(search)}` : ""}`),
  writeOffs: () => get<{ items: { id: string; unit: string; tenant: string; amount: number; reason: string; status: string; createdAt: string }[] }>("/write-offs"),
  requestWriteOff: (b: { invoiceId: string; amount: number; reason: string }) => send("POST", "/write-offs", b),
  approveWriteOff: (id: string) => send("POST", `/write-offs/${id}/approve`),
  rejectWriteOff: (id: string) => send("POST", `/write-offs/${id}/reject`),
  chargeTypes: () => get<{ items: { id: string; name: string; code: string; isRecurring: boolean; defaultAmount: number; isVatApplicable: boolean }[] }>("/charge-types"),
  vacancies2: () => get<{ items: { id: string; unitNumber: string; askingRent: number; status: string; broker: string | null }[] }>("/vacancies"),
  tenantScoring: (search?: string) => get<{ rows: ScoreRow[] }>(`/tenant-scoring${search ? `?search=${encodeURIComponent(search)}` : ""}`),
};
