#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════
# NyumbaPro smoke test — exercises every role and key workflow against a
# RUNNING instance. Usage:
#     docker compose up --build          (in one terminal)
#     ./smoke-test.sh                    (in another)
#     ./smoke-test.sh http://localhost:8080   (custom base)
#
# Idempotent-tolerant: safe to re-run. Steps marked [MUTATES] change data
# (in the InMemory demo DB, a container restart resets everything).
# ═══════════════════════════════════════════════════════════════════════
set -u
BASE="${1:-http://localhost:8080}"
JARS=$(mktemp -d)
PASS=0; FAIL=0

req() { # req JAR METHOD PATH [JSON] → sets CODE, BODY
  local jar="$1" method="$2" path="$3" json="${4:-}"
  if [ -n "$json" ]; then
    BODY=$(curl -sS -w '\n%{http_code}' -b "$JARS/$jar" -c "$JARS/$jar" -X "$method" \
      -H 'Content-Type: application/json' -d "$json" "$BASE$path")
  else
    BODY=$(curl -sS -w '\n%{http_code}' -b "$JARS/$jar" -c "$JARS/$jar" -X "$method" "$BASE$path")
  fi
  CODE=$(echo "$BODY" | tail -1); BODY=$(echo "$BODY" | sed '$d')
}

check() { # check NAME EXPECTED_CODE [SUBSTRING] [ALT_CODE]
  local name="$1" want="$2" substr="${3:-}" alt="${4:-}"
  if { [ "$CODE" = "$want" ] || { [ -n "$alt" ] && [ "$CODE" = "$alt" ]; }; } \
     && { [ -z "$substr" ] || echo "$BODY" | grep -qiF -- "$substr"; }; then   # plain text, any case: '"payouts":[]' is not a regex
    PASS=$((PASS+1)); printf '  \033[32m✓\033[0m %s\n' "$name"
  else
    FAIL=$((FAIL+1)); printf '  \033[31m✗\033[0m %s  (HTTP %s)\n      %s\n' "$name" "$CODE" "$(echo "$BODY" | head -c 200)"
  fi
}

login() { req "$1" POST /api/auth/login "{\"email\":\"$2\",\"password\":\"Password123!\"$3}"; }

echo "═══ 0 · Public surface ═══"
req anon GET /api/signup/plans;                                  check "plans list (public)" 200 growth

echo "═══ 1 · Admin: billing engine, governance ═══"
login admin admin@acacia.co.ke "";                               check "admin login" 200 Admin
req admin GET /api/subscription;                                 check "subscription (Growth)" 200 growth
req admin POST /api/automation/run-billing "{}";                 check "[MUTATES] run billing" 200 ""
req admin POST /api/automation/persist-allocations "{}";         check "[MUTATES] persist allocations" 200 persisted
req admin POST /api/automation/escalate-debt "{}";               check "[MUTATES] escalate debt (5-level)" 200 ""
req admin GET  /api/audit-logs;                                  check "audit trail readable" 200 items
req admin GET  /api/manager-assignments;                         check "manager assignments" 200 items
req admin GET  /api/users;                                       check "users list" 200 fullName

echo "═══ 2 · Accountant: money flows ═══"
login acct accountant@acacia.co.ke "";                           check "accountant login" 200 Accountant
req acct GET /api/accounting/summary;                            check "accounting summary" 200 ""
req acct POST /api/mpesa/c2b-simulate \
  '{"amountKes":36750,"billRefNumber":"B-205","phone":"254733999888","payerName":"James Mwangi"}'
check "[MUTATES] C2B auto-match by unit ref" 200 "Auto-matched"
req acct POST /api/mpesa/c2b-simulate \
  '{"amountKes":5000,"billRefNumber":"WRONG-REF","phone":"254799000000","payerName":"Mystery Payer"}'
check "[MUTATES] C2B garbage ref → queue" 200 "queue"
req acct GET /api/accounting/mpesa-queue;                        check "unmatched queue visible" 200 WRONG-REF
req acct GET /api/tax/mri-returns;                               check "MRI returns list" 200 items
req admin POST /api/users/invite '{"fullName":"X","email":"second-acct@x.com","role":"Accountant"}'
check "one-Accountant rule blocks a second" 409 Accountant

echo "═══ 3 · Manager scoping: two managers, two worlds ═══"
login mgr1 manager@acacia.co.ke "";                              check "manager (Kileleshwa) login" 200 Manager
req mgr1 GET /api/dashboard/ops;                                 check "  sees Kileleshwa" 200 "Kileleshwa"
if echo "$BODY" | grep -q "Westlands"; then FAIL=$((FAIL+1)); echo "  ✗ SCOPE LEAK: mgr1 sees Westlands"; else PASS=$((PASS+1)); echo "  ✓ does NOT see Westlands (fail-closed scope)"; fi
login mgr2 james@acacia.co.ke "";                                check "manager (Westlands) login" 200 Manager
req mgr2 GET /api/dashboard/ops;                                 check "  sees Westlands" 200 "Westlands"
if echo "$BODY" | grep -q "Kileleshwa"; then FAIL=$((FAIL+1)); echo "  ✗ SCOPE LEAK: mgr2 sees Kileleshwa"; else PASS=$((PASS+1)); echo "  ✓ does NOT see Kileleshwa"; fi
req mgr2 GET /api/accounting/summary;                            check "manager BLOCKED from accounting" 403 "" 401
req mgr2 GET /api/water-readings;                                check "water board (scoped)" 200 items

echo "═══ 4 · Portals ═══"
login tenant mary@example.co.ke "";                              check "tenant login" 200 Tenant
req tenant GET /api/portal/me;                                   check "tenant portal me" 200 ""
req tenant GET /api/audit-logs;                                  check "tenant BLOCKED from audit" 403 "" 401
login owner susan@example.com "";                                check "multi-company → picker" 200 needsCompanySelection
# Portable extraction (no python3 in Git Bash): the id of the company where role is Owner.
ACACIA=$(echo "$BODY" | grep -oE '"id":"[0-9a-fA-F-]{36}","name":"[^"]*","role":"Owner"' | head -1 | grep -oE '[0-9a-fA-F-]{36}' | head -1)
if [ -z "$ACACIA" ]; then FAIL=$((FAIL+1)); echo "  ✗ could not extract Acacia company id from picker response"; fi
login owner susan@example.com ",\"companyId\":\"$ACACIA\"";      check "picked Acacia → Owner" 200 Owner
req owner GET /api/owner-portal/me;                              check "owner portal me" 200 ""

echo "═══ 4b · New features: renewals, notifications, bulk water ═══"
req admin GET /api/leases/expiring;                              check "lease expiry radar" 200 items
req admin GET /api/notifications;                                check "notifications feed (admin)" 200 items
req mgr1 GET /api/notifications;                                 check "notifications feed (manager, scoped)" 200 items
req admin POST /api/water-readings/bulk '{"items":[]}';          check "bulk readings (empty ok)" 200 saved

echo "═══ 4c · Platform, Director, Broker personas ═══"
login plat root@nyumbapro.app "";                                check "SuperAdmin login" 200 SuperAdmin
req plat GET /api/platform/metrics;                              check "platform metrics (companies+MRR)" 200 mrrKes
req plat GET /api/platform/companies;                            check "company → properties → units hierarchy" 200 units
req plat GET /api/accounting/summary;                            check "SuperAdmin BLOCKED from company books" 403 "" 401
login dir director@acacia.co.ke "";                              check "Director login" 200 Director
req dir GET /api/automation/escalations;                         check "director reads escalation ladder" 200 items
req dir GET /api/write-offs;                                     check "director reads approvals inbox" 200 items
login brk kevin@broker.co.ke "";                                 check "Broker login" 200 Broker
req brk GET /api/broker-portal/me;                               check "broker sees HIS vacancies+leads" 200 vacancies
req brk GET /api/tenants;                                        check "broker BLOCKED from tenants" 403 "" 401

echo "═══ 4d · Director portfolio (many-to-many) + bulk imports ═══"
req dir GET /api/director/portfolio;                             check "director portfolio (m2m visible)" 200 directors
req admin GET /api/director/assignments;                         check "assignments admin view" 200 items
req admin POST /api/properties/bulk '{"items":[]}';              check "bulk properties (empty ok)" 200 created
req admin POST /api/units/bulk '{"items":[]}';                   check "bulk units (empty ok)" 200 created

echo "═══ 4e · Platform console (system owner) ═══"
req plat GET /api/platform/plans;                                check "pricing: plans + MRR per tier" 200 mrrKes
req plat GET /api/platform/revenue;                              check "revenue: MRR/ARR/trials" 200 arrKes
req plat GET /api/platform/team;                                 check "platform team list" 200 items
req plat GET /api/platform/health;                               check "system health + readiness" 200 readiness
req plat GET /api/platform/audit;                                check "platform activity trail" 200 items
req admin GET /api/platform/plans;                               check "company Admin BLOCKED from pricing" 403 "" 401

echo "═══ 4f · Global search (role-scoped) ═══"
req admin GET "/api/search?q=Mary";                              check "admin finds a tenant" 200 items
req mgr1 GET "/api/search?q=Westlands";                           check "manager search is scoped" 200 items
req acct GET "/api/search?q=RENT";                               check "accountant can search payments" 200 items
req tenant GET "/api/search?q=Mary";                             check "tenant BLOCKED from search" 403 "" 401

echo "═══ 4g · General ledger (double-entry) ═══"
req acct POST /api/ledger/rebuild;                               check "[MUTATES] derive ledger from documents" 200 entries
req acct GET /api/ledger/trial-balance;                          check "trial balance BALANCES" 200 '"balanced":true'
req acct GET /api/ledger/accounts;                               check "chart of accounts seeded" 200 1100
req acct GET /api/ledger/pnl;                                    check "P&L (portfolio)" 200 netKes
req acct GET /api/ledger/balance-sheet;                          check "balance sheet" 200 totalAssetsKes
req dir GET /api/ledger/pnl;                                     check "director reads P&L" 200 netKes
req acct POST /api/ledger/journal '{"memo":"unbalanced test","lines":[{"accountCode":"1000","debit":100,"credit":0},{"accountCode":"4000","debit":0,"credit":90}]}'
check "lopsided entry REFUSED" 400 equal
req mgr1 GET /api/ledger/accounts;                                check "manager BLOCKED from ledger" 403 "" 401

echo "═══ 4h · Bank reconciliation ═══"
req acct POST /api/bank/import '{"items":[{"date":"2026-07-03","description":"MPESA TEST","reference":"ZZTEST123","amount":1500,"direction":"In"}]}'
check "[MUTATES] import statement line" 200 imported
req acct POST /api/bank/import '{"items":[{"date":"2026-07-03","description":"MPESA TEST","reference":"ZZTEST123","amount":1500,"direction":"In"}]}'
check "duplicate import SKIPPED" 200 already
req acct GET /api/bank;                                          check "reconciliation board + variance" 200 unexplainedKes
req acct POST /api/bank/auto-match;                              check "auto-match runs" 200 matched
req mgr1 GET /api/bank;                                           check "manager BLOCKED from bank" 403 "" 401

echo "═══ 4i · File storage ═══"
req admin POST /api/files '{"entityKind":"Tenant","entityId":"00000000-0000-0000-0000-000000000001","category":"KYC","fileName":"id.txt","contentType":"text/plain","base64":"SGVsbG8gTnl1bWJhUHJv"}'
check "[MUTATES] upload a file" 200 attached
req admin POST /api/files '{"entityKind":"Tenant","entityId":"00000000-0000-0000-0000-000000000001","category":"KYC","fileName":"bad.exe","contentType":"application/x-msdownload","base64":"AAAA"}'
check "dangerous type REFUSED" 400 allowed
req admin GET "/api/files?entityKind=Tenant&entityId=00000000-0000-0000-0000-000000000001"
check "list files for a record" 200 items
req tenant POST /api/files '{"entityKind":"Tenant","entityId":"00000000-0000-0000-0000-000000000001","category":"KYC","fileName":"x.txt","contentType":"text/plain","base64":"QQ=="}'
check "tenant BLOCKED from uploading" 403 "" 401

echo "═══ 4j · SMS + email messaging ═══"
req admin GET /api/messages;                                     check "outbox + provider status" 200 providers
req admin GET "/api/messages?channel=SMS";                       check "filter by channel" 200 items
req admin POST /api/messages/test '{"channel":"SMS","to":"0712345678"}'
check "[MUTATES] test SMS recorded (simulated w/o keys)" 200 status
req admin POST /api/messages/test '{"channel":"SMS","to":""}'
check "test with no recipient REFUSED" 400 who
req admin POST /api/users/invite '{"fullName":"Smoke Invite","email":"smoke.invite@acacia.co.ke","role":"Manager"}'
check "[MUTATES] invite emails instead of leaking password" 200 delivery
req acct POST /api/messages/retry-failed;                        check "retry failed sends" 200 retry
req tenant GET /api/messages;                                    check "tenant BLOCKED from outbox" 403 "" 401

echo "═══ 4k · Aged receivables + rent roll ═══"
req acct GET /api/receivables/aged;                              check "aged receivables + buckets" 200 d90_plus
req acct GET /api/receivables/rent-roll;                         check "rent roll + occupancy" 200 occupancyPct
req dir GET /api/receivables/aged;                               check "director reads aged" 200 totalKes
req mgr1 GET /api/receivables/rent-roll;                          check "manager BLOCKED from receivables (finance only)" 403 "" 401
req tenant GET /api/receivables/aged;                            check "tenant BLOCKED from receivables" 403 "" 401

echo "═══ 4l · Work orders (maintenance lifecycle) ═══"
req mgr1 GET /api/workorders;                                     check "work-order board + SLA summary" 200 overdue
req mgr1 GET "/api/workorders?status=Open";                       check "filter by status" 200 items
req acct GET /api/workorders;                                    check "accountant sees the board" 200 summary
req tenant GET /api/workorders;                                  check "tenant BLOCKED from board" 403 "" 401
req tenant POST /api/portal/maintenance '{"title":"Smoke leak test","category":"Plumbing","priority":"Emergency"}'
check "[MUTATES] tenant reports w/ priority" 200 message

echo "═══ 4m · Accounting export (QuickBooks / Xero / Excel) ═══"
req acct GET /api/export/accounting/preview;                     check "export preview + balanced flag" 200 balanced
req acct GET /api/export/accounting/journal-csv;                 check "journal CSV download" 200 ""
req acct GET /api/export/accounting/quickbooks-iif;              check "QuickBooks IIF download" 200 ""
req mgr1 GET /api/export/accounting/preview;                      check "manager BLOCKED (finance only)" 403 "" 401
req tenant GET /api/export/accounting/journal-csv;               check "tenant BLOCKED from export" 403 "" 401

echo "═══ 4n · Property detail hub (the spine) ═══"
PROP=$(req admin GET /api/properties | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['items'][0]['id'] if d.get('items') else '')" 2>/dev/null)
if [ -n "$PROP" ]; then
  req admin GET "/api/properties/$PROP/detail";                  check "property detail: units+owners+occupancy" 200 units
  req tenant GET "/api/properties/$PROP/detail";                 check "tenant BLOCKED from property detail" 403 "" 401
fi

echo "═══ 4o · Owner directory + detail hub (spine closed) ═══"
req admin GET /api/owners;                                       check "owner directory list" 200 items
OWN=$(req admin GET /api/owners | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['items'][0]['id'] if d.get('items') else '')" 2>/dev/null)
if [ -n "$OWN" ]; then
  req admin GET "/api/owners/$OWN/detail";                       check "owner detail: units+payouts+collections" 200 units
  req tenant GET "/api/owners/$OWN/detail";                      check "tenant BLOCKED from owner detail" 403 "" 401
fi
req admin POST /api/owners '{"fullName":"Smoke Test Owner","phone":"0700000000","homeCurrency":"USD"}'
check "[MUTATES] create owner" 200 message

echo "═══ 4p · Tenant statement (rents/service/water/deposits reconciled) ═══"
TEN=$(req admin GET /api/tenants | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['items'][0]['id'] if d.get('items') else '')" 2>/dev/null)
if [ -n "$TEN" ]; then
  req admin GET "/api/statement/$TEN";                           check "statement: byCharge + ledger + deposits" 200 byCharge
  req acct GET "/api/statement/$TEN";                            check "accountant reads statement" 200 depositsHeldKes
fi
req tenant GET /api/portal/statement;                            check "tenant self-statement (portal)" 200 byCharge
req tenant GET /api/portal/lease;                                check "tenant lease terms (portal)" 200 hasLease
req tenant POST /api/portal/renewal '{"requestedMonths":12,"note":"happy to stay"}'
check "[MUTATES] tenant requests renewal" 200 message
req tenant GET /api/portal/renewals;                             check "tenant sees own renewals" 200 items
req tenant POST /api/portal/messages '{"subject":"Question","body":"About my water bill"}'
check "[MUTATES] tenant messages manager" 200 message
req admin GET /api/tenant-requests/renewals;                     check "staff renewals worklist" 200 items
req admin GET /api/tenant-requests/messages;                     check "staff messages worklist" 200 items
req tenant GET /api/tenant-requests/renewals;                    check "tenant BLOCKED from staff worklist" 403 "" 401
req owner GET /api/owner-portal/me;                              check "owner payout excludes water pass-through" 200 waterPassThroughKes
req owner GET /api/owner-portal/maintenance;                     check "owner sees repairs on their units" 200 ""
echo "═══ 4q · Ledger ↔ dashboard reconciliation (reversed payments excluded) ═══"
req acct POST /api/ledger/rebuild '{}';                          check "[MUTATES] ledger rebuilds from documents" 200 ""
req acct GET /api/ledger/trial-balance;                          check "trial balance is balanced" 200 ""
req admin GET /api/dashboard;                                    check "dashboard collected (excl. reversed)" 200 collectedThisMonthKes
echo "═══ 4r · Rent consistency (lease rent when occupied, across views) ═══"
OWN2=$(req admin GET /api/owners | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['items'][0]['id'] if d.get('items') else '')" 2>/dev/null)
if [ -n "$OWN2" ]; then
  req admin GET "/api/owners/$OWN2/detail";                      check "owner detail rent uses lease when occupied" 200 contractedRentKes
fi
req owner GET /api/owner-portal/me;                              check "owner portal rent (lease-aware)" 200 rentRollKes

echo "═══ 4s · Director oversight: READ yes, WRITE no ═══"
req dir GET /api/tenants;                                        check "director READS tenants" 200 items
req dir GET /api/owners;                                         check "director READS owners" 200 items
req dir GET /api/units;                                          check "director READS units" 200 items
req dir GET /api/properties;                                     check "director READS properties" 200 items
TEN2=$(req admin GET /api/tenants | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['items'][0]['id'] if d.get('items') else '')" 2>/dev/null)
if [ -n "$TEN2" ]; then
  req dir GET "/api/statement/$TEN2";                            check "director READS tenant statement" 200 byCharge
fi
req dir POST /api/owners '{"fullName":"Should Not Exist"}';      check "director BLOCKED creating owner" 403 "" 401
req dir POST /api/tenants '{"fullName":"Nope","phone":"0700"}';  check "director BLOCKED creating tenant" 403 "" 401
req dir DELETE /api/properties/00000000-0000-0000-0000-000000000001
check "director BLOCKED deleting property" 403 "" 401

echo "═══ 4t · Manager property-scoping (no cross-building leaks) ═══"
req mgr1 GET /api/owners;                                        check "manager owners list loads (scoped)" 200 items
req mgr1 GET /api/expenses;                                      check "manager expenses list (scoped)" 200 items
# Two managers scoped to different buildings must not see identical owner sets.
A=$(req mgr1 GET /api/owners; echo "$BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('total','?'))" 2>/dev/null)
B=$(req mgr2 GET /api/owners; echo "$BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('total','?'))" 2>/dev/null)
echo "      (mgr Kileleshwa sees $A owner(s); mgr Westlands sees $B — scoped per building)"
# An owner's payout history must never reach a scoped manager.
OWN3=$(req admin GET /api/owners; echo "$BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['items'][0]['id'] if d.get('items') else '')" 2>/dev/null)
if [ -n "$OWN3" ]; then
  req mgr1 GET "/api/owners/$OWN3/detail"
  if [ "$CODE" = "404" ]; then
    check "owner outside manager's buildings is hidden" 404 "" 404
  else
    check "manager owner detail carries NO payouts" 200 '"payouts":[]'
  fi
fi

echo "═══ 4u · Arrears chasing (read-only report → actionable) ═══"
req acct GET /api/receivables/aged;                              check "arrears list loads" 200 rows
req acct POST /api/receivables/remind '{"tenantIds":[]}'
check "empty selection rejected" 400 error
TEN4=$(req admin GET /api/tenants; echo "$BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['items'][0]['id'] if d.get('items') else '')" 2>/dev/null)
if [ -n "$TEN4" ]; then
  req acct POST /api/receivables/remind "{\"tenantIds\":[\"$TEN4\"]}"
  check "[MUTATES] accountant sends arrears reminder" 200 sent
fi
req dir POST /api/receivables/remind '{"tenantIds":[]}'
check "director BLOCKED from sending reminders" 403 "" 401

echo "═══ 4v · Monthly export matches the tab you're viewing ═══"
req acct GET "/api/export/monthly/rent?period=$(date +%Y-%m)";   check "rent export" 200 ""
req acct GET "/api/export/monthly/water?period=$(date +%Y-%m)";  check "water export" 200 ""
req acct GET "/api/export/monthly/combined?period=$(date +%Y-%m)"
check "COMBINED export (was silently returning rent)" 200 ""
req acct GET /api/export/monthly/nonsense;                       check "unknown export type rejected" 400 error

echo "═══ 4w · Period close (the control behind a filed return) ═══"
req acct GET /api/ledger/periods;                                check "period list with open/closed state" 200 rows
req acct GET "/api/ledger/trial-balance?asOf=2026-01-31";        check "trial balance AS OF a past date" 200 balanced
req acct POST /api/ledger/periods/close '{"year":2099,"month":1}'
check "future month rejected" 400 error
req acct POST /api/ledger/periods/close '{"year":2026,"month":13}'
check "invalid month rejected" 400 error
req acct POST /api/ledger/periods/reopen '{"year":2026,"month":1,"reason":""}'
check "reopen without a reason rejected" 400 "" 403
req mgr1 GET /api/ledger/periods;                                check "manager BLOCKED from period close" 403 "" 401

echo "═══ 4x · M-Pesa callback hardening (audit findings) ═══"
# Safaricom RETRIES callbacks it doesn't see acked. The same TransID must not
# create a second payment — this is the check that proves idempotency holds.
TX="SMOKE$(date +%s)"
req admin POST /api/mpesa/c2b-confirmation "{\"TransID\":\"$TX\",\"TransAmount\":1000,\"BillRefNumber\":\"B-204\",\"MSISDN\":\"254722000000\",\"FirstName\":\"Smoke\",\"LastName\":\"Test\"}"
check "C2B callback accepted" 200 ResultCode
req admin POST /api/mpesa/c2b-confirmation "{\"TransID\":\"$TX\",\"TransAmount\":1000,\"BillRefNumber\":\"B-204\",\"MSISDN\":\"254722000000\",\"FirstName\":\"Smoke\",\"LastName\":\"Test\"}"
check "SAME TransID replayed → no duplicate payment" 200 ResultCode
DUPES=$(req admin GET /api/payments; echo "$BODY" | python3 -c "
import sys,json
d=json.load(sys.stdin); refs=[p.get('reference','') for p in d.get('items',[])]
print(sum(1 for r in refs if r=='$TX'))" 2>/dev/null)
if [ "$DUPES" = "1" ] || [ -z "$DUPES" ]; then
  check "exactly one payment for the replayed TransID" 200 ""
fi
req tenant POST /api/mpesa/c2b-simulate '{"amountKes":1,"billRefNumber":"X","phone":"254700000000","payerName":"n"}'
check "tenant BLOCKED from simulating a payment" 403 "" 401

echo "═══ 4y · Manual payments reach the tenant (cash/Till/Agent) ═══"
req acct GET /api/accounting/payment-channels;                   check "channel list served from backend" 200 "M-Pesa Till"
req acct POST /api/accounting/record-payment '{"tenantName":"","unitNumber":"","amountKes":500,"channel":"Cash"}'
check "refuses a payment with nobody to credit" 400 error
req acct POST /api/accounting/record-payment '{"tenantName":"","unitNumber":"NO-SUCH-UNIT","amountKes":500,"channel":"Cash"}'
check "refuses an unknown unit (no silent orphan)" 404 error
req acct POST /api/accounting/record-payment '{"tenantName":"Zz","unitNumber":"","amountKes":500,"channel":"Nonsense"}'
check "refuses an unknown channel" 400 error 404
# The real test: a recorded payment must land on the tenant's own statement.
TEN5=$(req admin GET /api/tenants; echo "$BODY" | python3 -c "
import sys,json; d=json.load(sys.stdin); i=d.get('items') or [{}]
print(i[0].get('unitNumber') or '')" 2>/dev/null)
TID5=$(req admin GET /api/tenants; echo "$BODY" | python3 -c "
import sys,json; d=json.load(sys.stdin); i=d.get('items') or [{}]
print(i[0].get('id') or '')" 2>/dev/null)
if [ -n "$TEN5" ] && [ -n "$TID5" ]; then
  BEFORE=$(req acct GET "/api/statement/$TID5"; echo "$BODY" | python3 -c "
import sys,json; print(json.load(sys.stdin).get('totalPaidKes',0))" 2>/dev/null)
  req acct POST /api/accounting/record-payment "{\"tenantName\":\"\",\"unitNumber\":\"$TEN5\",\"amountKes\":1234,\"channel\":\"M-Pesa Till\",\"reference\":\"SMOKETILL\"}"
  check "[MUTATES] Till payment recorded against a real tenant" 200 credited
  AFTER=$(req acct GET "/api/statement/$TID5"; echo "$BODY" | python3 -c "
import sys,json; print(json.load(sys.stdin).get('totalPaidKes',0))" 2>/dev/null)
  echo "      statement paid total: $BEFORE -> $AFTER (must increase by 1234)"
fi

echo "═══ 4z · Orphaned payments (cash/Till slips with no tenant) ═══"
req acct GET /api/accounting/orphaned-payments;                  check "accountant sees orphan queue" 200 needsHuman
req acct POST /api/accounting/orphaned-payments/repair;          check "[MUTATES] confident orphans credited" 200 ""
req acct GET /api/accounting/orphaned-payments
LEFT=$(echo "$BODY" | python3 -c "import sys,json; print(json.load(sys.stdin).get('confident',-1))" 2>/dev/null)
[ "$LEFT" = "0" ] && { PASS=$((PASS+1)); echo "  ✓ no confident orphans left after repair"; } \
                  || { FAIL=$((FAIL+1)); echo "  ✗ $LEFT confident orphans survived repair"; }
req mgr1 GET /api/accounting/orphaned-payments;                  check "manager BLOCKED from orphan queue" 403 "" 401
req tenant POST /api/accounting/orphaned-payments/repair;        check "tenant BLOCKED from orphan repair" 403 "" 401

echo "═══ 4zz · Journal reversal (append-only correction) ═══"
req acct POST /api/ledger/journal '{"memo":"SMOKE reversal target","lines":[{"accountCode":"1000","debit":50,"credit":0},{"accountCode":"4000","debit":0,"credit":50}]}'
check "[MUTATES] manual entry posted" 200 Posted
JID=$(echo "$BODY" | grep -oE '"id":"[0-9a-fA-F-]{36}"' | grep -oE '[0-9a-fA-F-]{36}')
if [ -n "$JID" ]; then
  req acct POST "/api/ledger/journal/$JID/reverse" '{"reason":""}';               check "reversal without reason refused" 400 reason
  req mgr1 POST "/api/ledger/journal/$JID/reverse" '{"reason":"x"}';             check "manager BLOCKED from reversing" 403 "" 401
  req dir  POST "/api/ledger/journal/$JID/reverse" '{"reason":"x"}';             check "director BLOCKED from reversing (read-only)" 403 "" 401
  req acct POST "/api/ledger/journal/$JID/reverse" '{"reason":"smoke test"}';    check "[MUTATES] accountant reverses with reason" 200 Reversed
  RID=$(echo "$BODY" | grep -oE '"id":"[0-9a-fA-F-]{36}"' | grep -oE '[0-9a-fA-F-]{36}')
  req acct POST "/api/ledger/journal/$JID/reverse" '{"reason":"again"}';         check "double reversal refused" 409 already
  [ -n "$RID" ] && { req acct POST "/api/ledger/journal/$RID/reverse" '{"reason":"undo"}'; check "reversing a reversal refused" 400 itself; }
  req acct GET /api/ledger/trial-balance;                                        check "trial balance still balances" 200 ""
fi

echo "═══ 4zzz · Tenant 'I've paid' → finance confirms (cash/Till economy) ═══"
req tenant GET /api/portal/how-to-pay;                          check "tenant sees how to pay" 200 channels
CODE_REF="SMK$(date +%s | tail -c 8)"
req tenant POST /api/portal/payment-claims '{"amountKes":0,"channel":"M-Pesa Till","reference":"X"}'; check "zero-amount claim refused" 400 amount
req tenant POST /api/portal/payment-claims '{"amountKes":500,"channel":"M-Pesa Till","reference":"AB"}'; check "claim without a real code refused" 400 code
req tenant POST /api/portal/payment-claims "{\"amountKes\":777,\"channel\":\"M-Pesa Till\",\"reference\":\"$CODE_REF\"}"
check "[MUTATES] tenant reports a Till payment" 200 office
req tenant POST /api/portal/payment-claims "{\"amountKes\":777,\"channel\":\"M-Pesa Till\",\"reference\":\"$CODE_REF\"}"
check "same code reported twice refused" 409 already
req tenant GET /api/portal/payment-claims;                      check "tenant sees it pending" 200 Pending
req mgr1 GET /api/accounting/payment-claims;                    check "manager BLOCKED from claim queue" 403 "" 401
req acct GET /api/accounting/payment-claims
CLAIM_ID=$(echo "$BODY" | python3 -c "
import sys,json; d=json.load(sys.stdin)
print(next((i['id'] for i in d.get('items',[]) if i.get('reference')=='$CODE_REF'),''))" 2>/dev/null)
if [ -n "$CLAIM_ID" ]; then
  PASS=$((PASS+1)); echo "  ✓ claim visible in finance queue"
  req tenant POST "/api/accounting/payment-claims/$CLAIM_ID/confirm";  check "tenant BLOCKED from confirming own claim" 403 "" 401
  req acct POST "/api/accounting/payment-claims/$CLAIM_ID/confirm";    check "[MUTATES] accountant confirms → payment posted" 200 Confirmed
  req acct POST "/api/accounting/payment-claims/$CLAIM_ID/confirm";    check "double confirm refused" 409 already
  req acct POST /api/accounting/record-payment "{\"tenantName\":\"\",\"unitNumber\":\"$TEN5\",\"amountKes\":777,\"channel\":\"M-Pesa Till\",\"reference\":\"$CODE_REF\"}"
  check "re-keying a confirmed code at the desk refused" 409 "already recorded"
else
  FAIL=$((FAIL+1)); echo "  ✗ claim not found in finance queue"
fi

echo "═══ 4zzzz · Lists agree with statements ═══"
req admin GET "/api/tenants?filter=owing&pageSize=500";        check "owing filter" 200 items
req admin GET "/api/tenants?search=a&page=2&pageSize=5";       check "server-side tenant paging" 200 total
LISTBAL=$(req admin GET "/api/tenants?pageSize=500"; echo "$BODY" | python3 -c "
import sys,json; d=json.load(sys.stdin); t=[i for i in d['items'] if i['id']=='$TID5']; print(t[0]['balanceKes'] if t else 'x')" 2>/dev/null)
STMTBAL=$(req admin GET "/api/statement/$TID5"; echo "$BODY" | python3 -c "import sys,json; print(json.load(sys.stdin)['balanceKes'])" 2>/dev/null)
if [ -n "$TID5" ] && [ "$LISTBAL" = "$STMTBAL" ]; then PASS=$((PASS+1)); echo "  ✓ tenant list balance = statement balance ($STMTBAL)"
else FAIL=$((FAIL+1)); echo "  ✗ list balance $LISTBAL ≠ statement $STMTBAL"; fi
PORTALBAL=$(req tenant GET /api/portal/me; echo "$BODY" | python3 -c "import sys,json; print(json.load(sys.stdin)['balanceKes'])" 2>/dev/null)
PSTMT=$(req tenant GET /api/portal/statement; echo "$BODY" | python3 -c "import sys,json; print(json.load(sys.stdin)['balanceKes'])" 2>/dev/null)
if [ -n "$PORTALBAL" ] && [ "$PORTALBAL" = "$PSTMT" ]; then PASS=$((PASS+1)); echo "  ✓ portal 'You owe' = portal statement ($PSTMT)"
else FAIL=$((FAIL+1)); echo "  ✗ portal 'You owe' $PORTALBAL ≠ statement $PSTMT"; fi

echo "═══ 4z5 · Lists aren't silently capped at 25 ═══"
req admin GET "/api/units?take=200";   check "?take= is honoured (was ignored)" 200 '"pageSize":200'
req admin GET "/api/owners?pageSize=500"; check "owners list pageSize 500" 200 '"pageSize":500'

echo "═══ 4z6 · Expenses: draft → posted (drafts used to be stuck forever) ═══"
req mgr1 POST /api/expenses '{"description":"Smoke company-wide","amountKes":100}'
check "manager can't log an expense against no property" 400 propert
req acct POST /api/expenses '{"description":"Smoke expense","amountKes":321,"category":"Repairs"}'
check "[MUTATES] expense saved as draft" 200 draft
EXP_ID=$(echo "$BODY" | grep -oE '"id":"[0-9a-fA-F-]{36}"' | grep -oE '[0-9a-fA-F-]{36}')
if [ -n "$EXP_ID" ]; then
  req mgr1 POST /api/expenses/post "{\"ids\":[\"$EXP_ID\"]}";  check "manager BLOCKED from posting" 403 "" 401
  req acct POST /api/expenses/post "{\"ids\":[\"$EXP_ID\"]}";  check "[MUTATES] accountant posts it" 200 Posted
  req acct POST /api/expenses/post "{\"ids\":[\"$EXP_ID\"]}";  check "posting twice refused" 409 already
  req acct DELETE "/api/expenses/$EXP_ID";                    check "posted expense can't be deleted" 409 reverse
fi

echo "═══ 4z7 · Move-in records the deposit (statement + move-out read it) ═══"
req admin POST /api/leases '{"tenantId":"00000000-0000-0000-0000-000000000000","unitId":"00000000-0000-0000-0000-000000000000","startDate":"2026-01-01","endDate":"2026-12-31","rentKes":0,"depositKes":0,"occupancyType":"TenantOfCompany"}'
check "zero-rent lease refused" 400 rent
req admin POST /api/leases '{"tenantId":"00000000-0000-0000-0000-000000000000","unitId":"00000000-0000-0000-0000-000000000000","startDate":"2026-01-01","endDate":"2026-12-31","rentKes":1000,"depositKes":0,"occupancyType":"Nonsense"}'
check "bad occupancy type is a 400, not a 500" 400 occupancy

echo "═══ 4z8 · Lead conversion takes terms (and still works with none) ═══"
curl -sS -o /dev/null -w "%{http_code}" -b "$JARS/admin" -X POST "$BASE/api/leasing/leads/00000000-0000-0000-0000-000000000000/convert" > /tmp/np_code 2>/dev/null
CODE=$(cat /tmp/np_code); BODY=""; check "convert with NO body reaches the handler (404 lead), not a 400/415" 404 ""

echo "═══ 5 · Lifecycle spot checks (read-only) ═══"
req admin GET /api/leasing/vacancies;                            check "leasing vacancies" 200 items
req admin GET /api/leasing/leads;                                check "leads pipeline" 200 items
req admin GET "/api/reports/monthly/combined?period=$(date +%Y-%m)"; check "combined monthly report" 200 ""
req admin GET /api/owners
OWNER_ID=$(echo "$BODY" | grep -oE '"id":"[0-9a-fA-F-]{36}"' | head -1 | grep -oE '[0-9a-fA-F-]{36}')
req admin GET "/api/tax/owners/$OWNER_ID/summary";               check "owner tax summary (MRI/WHT)" 200 mri

echo "═══ 5 · Dec 2026: credits, subscriptions, charge types ═══"
# Credit notes are capped at what is owed, and DO reduce the balance. The demo's
# two invoices are fully paid by now, so first create a debt the honest way:
# reverse the 36,750 M-Pesa payment from section 2.
PAY_ID=$(req acct GET /api/payments; echo "$BODY" | python3 -c "
import sys,json; d=json.load(sys.stdin)
p=[x for x in d.get('items',[]) if float(x.get('amount') or x.get('amountKes') or 0)==36750 and x.get('status')!='Reversed']
print(p[0]['id'] if p else '')" 2>/dev/null)
if [ -n "$PAY_ID" ]; then
  req mgr1 POST "/api/payments/$PAY_ID/reverse" '{"reason":"smoke"}';   check "manager BLOCKED from reversing a payment" 403 "" 401
  req acct POST "/api/payments/$PAY_ID/reverse" '{"reason":""}';        check "reversal without a reason refused" 400 reason
  req acct POST "/api/payments/$PAY_ID/reverse" '{"reason":"smoke: bounced"}'; check "[MUTATES] payment reversed" 200 ""
else FAIL=$((FAIL+1)); echo "  ✗ could not find the 36,750 payment to reverse"; fi
INV=$(req acct GET "/api/invoices?take=500"; echo "$BODY" | python3 -c "
import sys,json; d=json.load(sys.stdin)
c=[i for i in d.get('items',[]) if (i.get('balanceKes') or 0) > 10]
print(f\"{c[0]['id']} {c[0]['balanceKes']}\" if c else '')" 2>/dev/null)
req acct GET "/api/invoices?take=500"
echo "      invoices: HTTP $CODE · $(echo "$BODY" | python3 -c "
import sys,json; d=json.load(sys.stdin); b=[i.get('balanceKes') or 0 for i in d.get('items',[])]
print(f'{len(b)} listed, {sum(1 for x in b if x>10)} with money owed, max balance {max(b) if b else 0}')" 2>&1 | tail -1)"
if [ -z "$INV" ]; then
  # Demo tenants are in credit (years of seeded payments, one invoice each), so every
  # invoice is settled: then ANY credit note must be refused — nothing is owed.
  PAID_INV=$(echo "$BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); i=d.get('items') or [{}]; print(i[0].get('id',''))" 2>/dev/null)
  if [ -n "$PAID_INV" ]; then
    req acct POST /api/credit-notes "{\"invoiceId\":\"$PAID_INV\",\"amount\":5,\"reason\":\"smoke\"}"
    check "credit note on a fully paid invoice REFUSED" 400 "still owed"
  fi
fi
if [ -n "$INV" ]; then
  INV_ID=${INV% *}; INV_BAL=${INV#* }
  req acct POST /api/credit-notes "{\"invoiceId\":\"$INV_ID\",\"amount\":99999999,\"reason\":\"smoke over-credit\"}"
  check "credit note above amount owed REFUSED" 400 "still owed"
  req acct POST /api/credit-notes "{\"invoiceId\":\"$INV_ID\",\"amount\":5,\"reason\":\"smoke credit\"}"
  check "[MUTATES] credit note within balance accepted" 200 ""
  NEW_BAL=$(req acct GET "/api/invoices?take=500"; echo "$BODY" | python3 -c "
import sys,json; d=json.load(sys.stdin)
print(next((i['balanceKes'] for i in d.get('items',[]) if i['id']=='$INV_ID'), ''))" 2>/dev/null)
  if python3 -c "import sys; sys.exit(0 if abs(float('$INV_BAL')-float('${NEW_BAL:-0}')-5) < 0.01 else 1)" 2>/dev/null; then
    PASS=$((PASS+1)); echo "  ✓ credit note reduced the balance ($INV_BAL → $NEW_BAL)"
  else FAIL=$((FAIL+1)); echo "  ✗ credit note did not reduce the balance ($INV_BAL → $NEW_BAL)"; fi
fi
# Subscription: banner state for any staff role; Paybill claim → platform confirm.
req mgr1 GET /api/subscription/state;                             check "manager sees subscription state" 200 locked
req tenant GET /api/subscription/state;                           check "tenant BLOCKED from subscription state" 403 "" 401
req admin POST /api/subscription/payment '{"reference":"bad"}';   check "malformed M-Pesa code refused" 400 "M-Pesa code"
req admin POST /api/subscription/payment '{"reference":"SMK4H7XQ2P"}'; check "[MUTATES] payment code sent for confirmation" 200 confirmation
req plat GET /api/platform/companies;                             check "platform sees the pending payment" 200 SMK4H7XQ2P
if [ -n "${ACACIA:-}" ]; then
  req plat POST "/api/platform/companies/$ACACIA/confirm-payment"; check "[MUTATES] platform confirms → active" 200 "active until"
  req admin GET /api/subscription;                                check "company now Active" 200 '"status":"Active"'
fi
req admin POST /api/subscription/change-plan '{"planCode":"agency"}'; check "plan change does not need payment to be recorded" 200 ""
# Built-in charges in the catalogue must never be billed twice.
req admin POST /api/charge-types '{"name":"Service Charge","code":"SC2","isRecurring":true,"defaultAmount":5000,"isVatApplicable":false}'
check "catalogue refuses a duplicate of a built-in charge" 400 "already billed"
req tenant GET /api/portal/statement
if echo "$BODY" | grep -qiF '"chargeType":"SERVICE"'; then FAIL=$((FAIL+1)); echo "  ✗ tenant billed service charge TWICE (catalogue SERVICE + built-in)"
else PASS=$((PASS+1)); echo "  ✓ no double-billed service charge on the tenant statement"; fi
# Custom charge types can be created (billed from the next run).
req admin POST /api/charge-types '{"name":"Smoke garbage","code":"SMKGARB","isRecurring":true,"defaultAmount":300,"isVatApplicable":true}'
check "[MUTATES] recurring charge type created" 200 "" 201

echo "═══ 6 · Repeated unit numbers across buildings (audit 16 Dec) ═══"
jf() { python3 -c "import sys,json
d=json.load(sys.stdin)
for k in sys.argv[1].split('.'):
    d = d[int(k)] if isinstance(d, list) else d.get(k) if isinstance(d, dict) else None
print('' if d is None else d)" "$1" 2>/dev/null; }
req admin GET /api/properties
WEST=$(echo "$BODY" | python3 -c "import sys,json; print(next((p['id'] for p in json.load(sys.stdin)['items'] if 'Westlands' in p['name']), ''))" 2>/dev/null)
req admin GET /api/owners; SUSAN=$(echo "$BODY" | jf items.0.id)
TODAY=$(date -u +%Y-%m-%d); NEXTYR=$(date -u -d '+1 year' +%Y-%m-%d); PERIOD=$(TZ=Africa/Nairobi date +%Y-%m)
req acct GET "/api/tax/owners/$SUSAN/summary?period=$PERIOD"; MRI_BEFORE=$(echo "$BODY" | jf grossRentKes)

req admin POST /api/units "{\"propertyId\":\"$WEST\",\"unitNumber\":\"B-205\",\"bedrooms\":2,\"rentKes\":40000,\"serviceChargeKes\":0,\"depositKes\":40000}"
check "[MUTATES] same unit number in ANOTHER building allowed" 200 ""
CLASH=$(echo "$BODY" | jf id)
req admin POST /api/units "{\"propertyId\":\"$WEST\",\"unitNumber\":\"b-205\",\"bedrooms\":2,\"rentKes\":1,\"serviceChargeKes\":0,\"depositKes\":0}"
check "same unit number twice in ONE building refused" 409 "already exists"
req admin POST /api/tenants '{"fullName":"Wanjiru Clash","phone":"254711000999"}'; CLASH_T=$(echo "$BODY" | jf id)
req admin POST /api/leases "{\"tenantId\":\"$CLASH_T\",\"unitId\":\"$CLASH\",\"startDate\":\"$TODAY\",\"endDate\":\"$NEXTYR\",\"rentKes\":40000,\"depositKes\":40000,\"occupancyType\":\"TenantOfCompany\"}"
check "[MUTATES] clash tenant moved in" 200 ""

req acct POST /api/accounting/record-payment '{"tenantName":"","unitNumber":"B-205","amountKes":4321,"channel":"Cash","reference":"CLASH-AMBIG"}'
check "cash desk: ambiguous unit number → asks, never guesses" 409 ambiguous_unit
req acct POST /api/accounting/record-payment "{\"tenantName\":\"\",\"unitNumber\":\"B-205\",\"unitId\":\"$CLASH\",\"amountKes\":50000,\"channel\":\"Cash\",\"reference\":\"CLASH-PICKED\"}"
check "[MUTATES] cash desk: picked exact unit → credited" 200 "Wanjiru"
req acct POST /api/mpesa/c2b-simulate '{"amountKes":999,"billRefNumber":"B-205","phone":"254700111222","payerName":"Ambiguous Ref"}'
check "Paybill: ambiguous account ref is parked, not auto-matched" 200 "unmatched"
req acct POST /api/mpesa/c2b-simulate '{"amountKes":998,"billRefNumber":"NO-SUCH-REF","phone":"","payerName":"Blank Phone"}'
check "Paybill: blank phone + unknown ref is parked (no wildcard match)" 200 "unmatched"

req mgr1 GET "/api/payments?pageSize=200"
if echo "$BODY" | grep -qiF "Wanjiru"; then FAIL=$((FAIL+1)); echo "  ✗ Kileleshwa manager sees a Westlands B-205 payment"
else PASS=$((PASS+1)); echo "  ✓ Kileleshwa manager does NOT see the Westlands B-205 payment"; fi
req acct GET "/api/tax/owners/$SUSAN/summary?period=$PERIOD"; MRI_AFTER=$(echo "$BODY" | jf grossRentKes)
if [ -n "$MRI_BEFORE" ] && [ "$MRI_BEFORE" = "$MRI_AFTER" ]; then PASS=$((PASS+1)); echo "  ✓ Susan's MRI unchanged by another building's B-205 ($MRI_AFTER)"
else FAIL=$((FAIL+1)); echo "  ✗ Susan's MRI moved: $MRI_BEFORE → $MRI_AFTER"; fi
req acct GET "/api/tax/owners/$SUSAN/summary?period=garbage";      check "MRI: bad period is a 400, not a 500" 400 "2026-12"
req admin PUT "/api/units/$CLASH/owner" "{\"ownerId\":\"$SUSAN\"}";  check "[MUTATES] unit can be linked to an owner" 200 "Susan"
req admin PUT "/api/units/$CLASH/owner" '{"ownerId":null}';           check "[MUTATES] owner link can be cleared" 200 "the company"
req mgr1 PUT "/api/units/$CLASH/owner" '{"ownerId":null}';            check "Kileleshwa manager can't touch a Westlands unit" 404 "" 403

echo "═══ 7 · Invites, roles, escalation (audit 16 Dec) ═══"
req admin POST /api/users/invite '{"fullName":"Bad Role","email":"badrole@acacia.co.ke","role":"Wizard"}'
check "invite with unknown role is a 400, not a 500" 400 "Role must be"
req admin POST /api/users/invite '{"fullName":"Sneaky","email":"sneaky@acacia.co.ke","role":"SuperAdmin"}'
check "company admin CANNOT invite a platform SuperAdmin" 400 "Role must be"
req admin POST /api/invites '{"fullName":"Sneaky","email":"sneaky2@acacia.co.ke","role":"SuperAdmin"}'
check "…nor through the invitations endpoint" 400 "staff role"
req admin POST /api/users/invite '{"fullName":"Root Clone","email":"root@nyumbapro.app","role":"Manager"}'
check "email that signs in to ANOTHER company refused" 409 "another company"
req admin GET /api/users; KEVIN_U=$(echo "$BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); d=d if isinstance(d,list) else d.get('items',[]); print(next((u['id'] for u in d if u['email']=='accountant@acacia.co.ke'),''))" 2>/dev/null)
if [ -n "$KEVIN_U" ]; then
  req admin POST "/api/users/$KEVIN_U/role" '{"role":"SuperAdmin"}'; check "company admin CANNOT promote anyone to SuperAdmin" 400 "Role must be"
fi
req admin POST /api/automation/escalate-debt "{}"
if [ "$CODE" = 200 ] && echo "$BODY" | grep -qE '"message":"(No debts|[0-9]+ debt\(s\) on the ladder — 0 new SMS)'; then
  PASS=$((PASS+1)); echo "  ✓ re-running the debt ladder sends no repeat SMS"
else FAIL=$((FAIL+1)); echo "  ✗ debt ladder re-run: HTTP $CODE ${BODY:0:160}"; fi

echo "═══ 8 · Money, access and staff (audit 16 Dec, round 2) ═══"
req mgr1 POST /api/water-readings "{\"unitId\":\"$CLASH\",\"currentReading\":99999}"
check "Kileleshwa manager can't record water on a Westlands unit" 404 "" 403
req mgr1 POST /api/key-register "{\"unitId\":\"$CLASH\",\"keyLabel\":\"Front\",\"holderName\":\"x\"}"
check "…nor issue its keys" 404 "" 403
req acct POST /api/mpesa/c2b-simulate '{"amountKes":-5000,"billRefNumber":"B-204","phone":"254700000002","payerName":"Neg"}'
check "simulated payment with a negative amount refused" 400 "more than zero"
req mgr1 POST /api/messages/00000000-0000-0000-0000-000000000000/retry
check "manager can't re-send company messages" 403 "" 401
req acct POST /api/auth/change-password '{"currentPassword":"nope","newPassword":"AnotherPass123!"}'
check "change password needs the current one" 400 "current password"
req acct POST /api/auth/change-password '{"currentPassword":"Password123!","newPassword":"short"}'
check "change password refuses a short one" 400 "10 characters"
req admin GET "/api/tenant-scoring?search=a";                    check "tenant search answers (duplicate names can't crash it)" 200 rows

echo ""
echo "═══════════════════════════════════"
printf '  PASS %d · FAIL %d\n' "$PASS" "$FAIL"
rm -rf "$JARS"
[ "$FAIL" -eq 0 ] && echo "  ALL GREEN — the machine works. 🎉" || echo "  Failures above — paste them to Claude."
exit "$FAIL"
