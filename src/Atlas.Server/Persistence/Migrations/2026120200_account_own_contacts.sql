-- 5.3.2 Lidé (docs/people-interaction-model.md §5.3): every active account has its own contact. No schema change: the job contacts.accounts
-- (AccountContactsJob, an idempotent rebuild from the current state that stays in the product) gives each active account without one its
-- own contact under the new rule (a single candidate by address is linked, any other account gets its own) and puts the account's address
-- on it, in batches after the start. The code reads both shapes meanwhile (GET /api/people/by-account/{id} makes a missing one on demand).
-- A new installation without accounts queues nothing.
INSERT INTO "JobRun"("JobId","Trigger","Reason","State")
SELECT 'contacts.accounts', 'event', 'Aktualizace na verzi 5.3.2', 'queued'
WHERE EXISTS (SELECT 1 FROM "UserAccount" WHERE "IsActive")
ON CONFLICT DO NOTHING;
