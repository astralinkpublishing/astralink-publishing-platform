# Razorpay invoice webhook for staging

The default pinned mode mirrors one INR test invoice in the Admin publishing service. It never creates a charge, issues an invoice, activates a project, changes signed installments or posts to accounting. Refunds and cancellations are outside this payment-only test. The test balance can only increase.

## Setup

1. Use the existing validated staging runtime with an isolated Firestore database. Keep all service credentials outside Git and browser bundles. The server identity needs access to the specific test secrets. Do not grant project-wide secret access.
2. Set RAZORPAY_TEST_ENABLED=true in staging. Mount RAZORPAY_TEST_KEYS from Secret Manager as JSON with key_id (rzp_test_ prefix) and key_secret. Set RAZORPAY_TEST_WEBHOOK_SECRET to an independent random secret (at least 24 characters). Use that same webhook secret in the **Test Mode** dashboard.
3. Set RAZORPAY_TEST_INVOICE_ID to the existing test invoice and RAZORPAY_TEST_TOTAL_PAISE to the expected integer (1000000 for INR 10,000). Never use live IDs. Startup fetches this invoice to recover payments made before webhook registration. If configuration or initial reconciliation fails, staging startup fails closed. Disable the opt-in to restore the previous startup behavior.
4. For a portal check set both RAZORPAY_TEST_AGREEMENT_ID and RAZORPAY_TEST_AGREEMENT_REVISION from the matching synthetic signed agreement's authenticated payment summary (agreementId and agreementRevision). Verify the test owner and agreed total before configuring. Without this mapping the invoice stays isolated. The existing payment summary authorizes finance staff and the verified linked holder. The extra panel refreshes with the existing payment summary on focus, manual refresh or its visible-page timer.
5. Forward HTTPS POST /api/v1/webhooks/razorpay/test to the staging publishing server through the trusted proxy. Preserve the exact JSON bytes, X-Razorpay-Signature and X-Razorpay-Event-Id. Configure invoice.partially_paid and invoice.paid in the Razorpay test dashboard. Do not forward the whole staging API publicly to enable this route.
6. Confirm the initial INR 5,000 paid and INR 5,000 due in razorpay_test_invoices/{invoiceId} for a half-paid INR 10,000 fixture. Before the final simulated payment, confirm the endpoint is reachable (unsigned JSON POST returns 400, disabled route returns 404). After payment expect HTTP 204 and INR 0 due. Check the mapped panel on both accounts. Test receipts in razorpay_test_events use a hashed key. Provider failures return 503 for retry. Restart staging to reconcile a missed event. Never use a real transaction.
7. To disable, turn off the dashboard subscription and remove RAZORPAY_TEST_ENABLED from staging. No production secret or payment plan needs changing.

## Local verification

Run from apps/admin with workspace dependencies and the separate server dependencies installed.

    node --experimental-strip-types --test tests/razorpaySandbox.test.ts server/tests/razorpay-webhook.test.mjs

The tests inject a simulated provider and a transactional in-memory database. No outbound provider call or hosted database is used.

## Dedicated Cloud Run receiver

Use this deployment instead of pointing a public route at the full publishing server. The receiver exposes only GET /health and POST /api/v1/webhooks/razorpay/test. It binds 0.0.0.0 on the injected PORT. No Admin, Zoho, agreement or account routes are included.

From apps/admin on Linux, run `bash scripts/prepare-razorpay-test.sh`. Its output is the path to a temporary source directory for Cloud Run source deployment. The Dockerfile installs locked server dependencies and starts only the receiver. Packaging does not deploy, grant IAM access or copy secrets.

- Use a separate staging Firebase project and a dedicated runtime identity with database access only on the staging database. Use the same project and database as the staging Admin payment summary. Do not grant any production database access.
- Name the Cloud Run service astralink-razorpay-test. Set GOOGLE_CLOUD_PROJECT and ASTRALINK_STAGING_PROJECT_ID to the staging project ID, ASTRALINK_DATABASE_ID to the explicit staging database ID, ASTRALINK_PRODUCTION_FIREBASE_PROJECT_ID to the actual production project ID for the equality guard, ASTRALINK_BACKEND_MODE=staging and ASTRALINK_STAGING_START_CONFIRMED=true. Cloud Run provides K_SERVICE and PORT.
- Set the test invoice, expected total and enable flag described above. Inject the two test secret values using Secret Manager, granting access only on those secrets. Keep agreement binding in the staging publishing server. No user mapping is inferred from a notification.
- Only expose the isolated receiver to Razorpay. Use the assigned HTTPS URL with the exact webhook path. Set a low maximum instance count and minimum zero. Startup reads the pinned test invoice on each cold start. A changed balance alone cannot verify delivery. Check the HTTP response and the new event receipt too.
- For rollback, disable the dashboard subscription and remove the dedicated service. No existing service image needs replacing.

Run `node --test server/tests/razorpay*.test.mjs` for the HTTP checks.

## New test author flow (opt-in, staging only)

Keep the working pinned test invoice and its expected amount as the startup check. Do not set the optional manual agreement ID and revision for this mode. Use a new synthetic, verified staging login without previous projects.

1. On the validated staging publishing server and the independent test webhook receiver, deploy this same revision with the same staging Firestore target, provider credentials, webhook secret and RAZORPAY_TEST_AUTHOR_UID. Use the exact Firebase UID of the synthetic account. Leave this variable unset for the original pinned-only mode. The public receiver cannot issue invoices or activate authors. Do not point the website's publishing API at it.
2. Use Main's canonical staged agreement build with the staging publishing API, test Firebase identity and portal. Choose a positive-value test plan, submit the request, link the invitation and finish both signatures. In My Account choose Create test invoice. The authenticated server reads the signed price, requests an INR test invoice with a synthetic contact, no notifications and partial payments enabled. No real GST invoice is generated.
3. Open test checkout, simulate the first payment, return to My Account and refresh the test payment. Check the remaining amount. Repeat for the balance. Use Refresh test payment if another staging process needs to obtain a new copy of the checkout URL.
4. Select Activate test workspace. The server requires a fresh paid invoice read and a stored signed invoice.paid event for that exact invoice and reference. Refreshing a balance alone is insufficient. Reload the test account and check that only the new test book appears. Confirm that a second account cannot access it. No commercial plan or real payment record is posted.
5. If invoice creation times out or its response is ambiguous, the claim remains pending for manual reconciliation. Check the provider dashboard for the test_reference before any retry. Do not erase the claim or reuse an earlier paid invoice. Changing the UID stops incoming updates for the previous dynamic test author. Disabling the flag does not revoke existing staging membership.

One test UID supports one bound agreement revision. Other users and commercial flows remain outside this experiment. The original pinned invoice, including any historic payment, cannot serve as activation evidence.
