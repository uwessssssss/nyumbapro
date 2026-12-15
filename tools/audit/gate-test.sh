#!/usr/bin/env bash
# Proves the subscription lock live. Run against an API started with
# SUBSCRIPTION_GATE=force whose demo company's trial ended yesterday.
B=${1:-http://localhost:8080}; PASS=0; FAIL=0; T=$(mktemp -d)
req() { CODE=$(curl -s -o "$T/body" -w "%{http_code}" -b "$T/$1" -c "$T/$1" -X "$2" "$B$3" -H 'Content-Type: application/json' ${4:+-d "$4"}); BODY=$(cat "$T/body"); }
check() { if [ "$CODE" = "$2" ] && { [ -z "$3" ] || echo "$BODY" | grep -qiF -- "$3"; }; then PASS=$((PASS+1)); echo "  ✓ $1"; else FAIL=$((FAIL+1)); echo "  ✗ $1 (HTTP $CODE) ${BODY:0:160}"; fi; }

echo "═══ Subscription lock (trial ended yesterday) ═══"
req admin POST /api/auth/login '{"email":"admin@acacia.co.ke","password":"Password123!"}';   check "admin can still sign in" 200 Admin
req admin GET /api/properties;                                    check "admin can still VIEW" 200 ""
req admin GET /api/subscription/state;                            check "state says locked" 200 '"locked":true'
req admin POST /api/charge-types '{"name":"x","code":"GATEX","isRecurring":true,"defaultAmount":1,"isVatApplicable":false}'
check "admin edit BLOCKED with 402" 402 subscription_locked
req admin POST /api/subscription/payment '{"reference":"GATE12345X"}';   check "admin can still PAY" 200 confirmation
req acct POST /api/auth/login '{"email":"accountant@acacia.co.ke","password":"Password123!"}'; check "accountant signs in" 200 ""
req acct POST /api/mpesa/c2b-simulate '{"amountKes":10,"billRefNumber":"B-205","phone":"254700000001","payerName":"Gate"}'
check "accountant edit BLOCKED with 402" 402 subscription_locked
req tenant POST /api/auth/login '{"email":"mary@example.co.ke","password":"Password123!"}';   check "tenant signs in" 200 Tenant
req tenant GET /api/portal/me;                                    check "tenant portal unaffected" 200 ""
req anon POST /api/mpesa/c2b-confirmation '{"TransID":"GATEC2B001","TransAmount":10,"MSISDN":"254700000002","BillRefNumber":"B-205","FirstName":"Gate","BusinessShortCode":""}'
check "M-Pesa rent callback still accepted" 200 ResultCode
echo "  PASS $PASS · FAIL $FAIL"
[ "$FAIL" = 0 ]
