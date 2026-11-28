---
name: payment-security
description: Protect payment, pricing and billing logic by computing amounts on the server and verifying payment webhooks. Use when building checkout, invoices, refunds, discounts, subscriptions, or payment provider integrations.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-19"
  activation-keywords: "stripe, checkout, payment, invoice, refund, subscription billing, price, discount, coupon, webhook signature, woocommerce order, paypal"
  activation-paths: "**/payments/**, **/billing/**, **/checkout/**, **/webhooks/**, **/*stripe*, **/*invoice*, **/*order*"
  activation-dependencies: "stripe, @stripe/stripe-js, stripe-php, laravel/cashier, paypal/rest-api-sdk-php, woocommerce, @shopify/shopify-api, braintree, razorpay"
  permissions: "read"
---

# Payment Security

Payment and pricing logic is business-critical: any value the client controls (price, quantity, currency, discount, user ID) can be forged. This skill ensures totals are computed from trusted server data, payment confirmations come only from verified provider events, and handlers are idempotent so money is never double-applied.

## When this skill activates

Activate when a task touches checkout flows, carts, price or discount calculation, tax and shipping, invoices, refunds, subscriptions and entitlements, payment provider SDKs, or payment and order webhooks (Stripe, PayPal, WooCommerce, Shopify, Razorpay). Do not activate on unrelated uses of the word "price" in copy.

## Instructions

1. Identify every place an amount, currency, quantity, discount or plan is determined. Each must derive from server-side catalog data, never from posted fields. Controls: SC-19.
2. Create payment objects from server-side price IDs or catalog lookups (for example Stripe Checkout Sessions with `price` IDs). Ignore client-supplied `amount`, `unit_price` and `currency`.
3. Validate quantities (integer, positive, bounded), coupon eligibility, stacking rules, expiry and per-user limits on the server; compute totals in integer minor units to avoid floating-point drift.
4. Treat the provider webhook as the source of truth for fulfilment. Verify the signature over the raw request body with the provider's library and a constant-time comparison, enforce timestamp tolerance, and reject unsigned or malformed events.
5. Make webhook handlers idempotent: store processed event IDs, use a unique constraint, and use idempotency keys on outbound payment requests so retries do not duplicate charges or grants.
6. Never fulfil an order from a browser redirect or client callback alone; confirm payment status server-side.
7. Bind orders and payment intents to the authenticated user and verify ownership on every read or refund (see authorization-security).
8. Restrict refund, credit and price-override operations to privileged roles, require re-authentication, and log them with actor and amount.
9. Never store card numbers, CVV or full magnetic data; use provider-hosted fields (Stripe Elements, Checkout). Keep secret keys server-side only (see secrets-management).
10. Handle failure paths: declined payments, partial refunds, disputes, and subscription downgrades must not leave entitlements granted.

Technology notes:

- PHP/Laravel: Cashier webhook middleware; verify `Stripe-Signature`; wrap fulfilment in a DB transaction with a unique event ID.
- JS/TS/React/Node: pass `express.raw` body to `stripe.webhooks.constructEvent`; create Checkout Sessions only on the server.
- WordPress/WooCommerce: never trust posted prices; recompute from the product catalog; verify gateway IPN or webhook signatures; check order ownership and nonces.
- Shopify: verify `X-Shopify-Hmac-Sha256` on webhooks; use Admin API price data, not storefront fields; respond 200 quickly and process idempotently.
- Python: `stripe.Webhook.construct_event`; Decimal or integer cents.
- Android/Kotlin: use the provider SDK for tokenization; never compute the charge amount on the device; Play Billing purchases must be verified server-side.

## Verification

1. Run `semgrep --config auto --json --output semgrep-pay.json .` and review findings on request-derived amounts and missing signature verification.
2. Tamper tests: change price, quantity (negative, zero, huge, fractional), currency, discount code and plan ID in the request; assert the server recomputes or rejects.
3. Webhook tests: invalid signature rejected, stale timestamp rejected, valid event processed once, duplicate event is a no-op, out-of-order events handled.
4. Authorization tests: user A cannot view, pay for or refund user B's order.
5. Use provider test mode and test cards (for example the Stripe CLI `stripe trigger payment_intent.succeeded` against a local or sandbox endpoint) only; never real payments.
6. `grep -rniE "(card_number|cvv|cvc|pan)" .` to confirm no raw card data is handled or logged.
7. Run `gitleaks detect --no-git -v --redact` to confirm no live keys (`sk_live_`) exist in source.

## Acceptance criteria

- [ ] All monetary values originate from trusted server data in integer minor units.
- [ ] Webhooks verify signatures on the raw body and enforce timestamp tolerance.
- [ ] Handlers and outbound payment calls are idempotent.
- [ ] Fulfilment depends on server-verified payment status.
- [ ] Order and refund access is authorized and logged.
- [ ] No card data is stored or logged; keys are server-side only.
- [ ] Tamper, webhook and authorization tests pass in test mode.

## Evidence to record

- Tamper test results (price, quantity, discount).
- Webhook verification code references and signature test output.
- Idempotency design (unique constraint or event ledger) reference.
- Scanner output with revision.
- Controls addressed: SC-19.

## Never

- Never claim a check passed if it did not run; note when only test mode was exercised.
- Never print or store raw secrets, card numbers or full webhook secrets; redact them.
- Never run real charges, refunds or active scanning against live payment environments that are not explicitly authorized.
- Never trust a client-posted total, price, discount or "paid" flag.
- Never skip signature verification "for testing" in code that can reach production.
- Never claim PCI DSS compliance; recommend provider-hosted payment fields to reduce scope.

## References

- OWASP Business Logic Security Cheat Sheet; OWASP ASVS V11 (Business Logic)
- OWASP Top 10 A04 Insecure Design; OWASP API Security Top 10 API6 (Unrestricted Access to Sensitive Business Flows)
- CWE-602, CWE-345, CWE-840, CWE-367
- Provider documentation on webhook signatures (Stripe, Shopify, PayPal)
- NIST SSDF SP 800-218 PW.1

These references guide engineering practice; following them does not constitute compliance or certification.
