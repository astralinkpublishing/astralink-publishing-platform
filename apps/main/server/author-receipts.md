# Author payment slips and manual GST PDFs

## Test receipts

The automated tests use a local provider fixture. The runtime feature is off by default. No provider invoice, project activation or commercial ledger entry is created.

For a later sandbox trial use one isolated test author with an archived agreement and a test Payment Page. Set ASTRALINK_RECEIPTS_TEST=true, RAZORPAY_TEST_AUTHOR_UID and RAZORPAY_TEST_PAGE_URL. Bind RAZORPAY_TEST_KEYS (key_id and key_secret JSON) and RAZORPAY_TEST_WEBHOOK_SECRET through the runtime secret store. Keep live payments disabled.

Open the agreement before payment. Use the same author email and the displayed agreement reference. Confirm that Razorpay returns the field as notes.agreement_reference on the fetched payment before relying on automated matching. Enable PDF receipts in Payment Page settings separately. Configure payment.captured and refund.processed on /api/v1/webhooks/author-receipts-test. Server-side payment verification uses test keys. Unmatched events never credit an agreement. Restrict author_test_receipts and author_test_payment_ids to server access.

The author can refresh their list and download a separate Astralink test acknowledgment. A refund removes the slip action. Review refunds, unmatched events and overpayments manually. Customer-supplied references must not authorize live access or settle real balances.

### Recover a missing test payment

After opening the signed agreement, use **Already paid?** and enter the Razorpay payment ID if the webhook is delayed. The authenticated POST to `/api/v1/publishing-requests/:id/receipts/verify` accepts a payment ID. The server fetches the provider record using test credentials and checks the current signed agreement, reference, owner email, currency, captured status, amount and refunds. Both paths use the same payment ID lock. A failed check does not authorize another charge. Reconcile exceptions before paying again.

Local checks used synthetic signed agreements, duplicate events, a missed callback, a partial payment and a refund. At 360px a browser fixture downloaded a test acknowledgment and removed the payment link and download action after refund. The provider page and real webhook delivery have not been exercised.

## Manual GST PDFs

In the connected Admin book payment schedule, select GST invoices, choose the issued PDF (up to 20 MB) and select Share PDF with author. Requires finance permission, an assigned active project and a matching executed contract and payment schedule. Test ledgers are excluded. Only the entitled author and authorized staff can retrieve the approved private file. The author opens Payments for the book or signed agreement and selects Download PDF. Sharing the file has no effect on paid or outstanding amounts.
