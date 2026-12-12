# PennyWise Insomnia collection

Import `PennyWise Auth API.json` in Insomnia with **Import > From File**. Select **Base Environment** and replace the example email, password, display name, and IDs before using the requests.

## Local setup

1. Configure the backend `.env`, start the API at `http://127.0.0.1:8000`, and apply database migrations.
2. Configure SMTP and use an inbox you can access for verification and recovery emails.
3. Run **Register**, copy the six-digit code from the email into `verification_code`, then run **Verify email**. The code expires after 10 minutes.
4. Run **Login** and copy `access_token` into the Base Environment. Insomnia stores the `pennywise_refresh` cookie for refresh and logout.
5. Use **Current user** to validate the access token. The collection also contains password reset/change, session management, finance CRUD, and analytics requests.

The collection includes health, authentication, session/password, account, category, transaction, analytics, and personal debt routes. Finance creation examples use IDs from the respective create responses. Create income and expense categories before trying the sample transaction requests. Transaction creates require a fresh `Idempotency-Key` for each new entry; reuse the same key only to retry an identical request.

## Personal debts

Debt records and their settlements are a separate ledger. They never change account balances, income/expense transactions, or analytics. Summary totals are grouped by currency, so different currencies are never added together.

1. Run **Create debt**. Choose `owed_to_me` when someone owes you or `i_owe` when you owe them. Currency defaults to your profile currency. Copy the response `id` into `debt_id`.
2. Run **List debts**, **Debt summary**, or **Get debt and settlement history**. List filters include direction, status, person name, due-date range, and archived state.
3. Run **Record debt settlement** for a partial or full amount. The request uses `debt_idempotency_key`; use a new key for a new payment and reuse it only when retrying the same payload. Copy the payment response `id` into `debt_payment_id`.
4. Run **Get debt and settlement history** to see paid amount, remaining amount, derived status, and payment history. A settlement cannot exceed the remaining debt.
5. Use **Correct a settlement (void payment)** to correct an erroneous payment. The entry remains visible as voided for audit history, while the remaining amount and status are recalculated. Reusing its idempotency key is rejected. Use **Archive debt** and **Restore debt** to hide or restore a debt without deleting its history. **Delete debt and settlement history** permanently removes the debt and all its settlements; this cannot be undone.

The sample credentials and IDs are placeholders. Replace them for local testing and do not use production credentials in a shared Insomnia environment.
