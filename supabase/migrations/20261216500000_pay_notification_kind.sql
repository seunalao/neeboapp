-- Pay alerts get their own notification kind. This is a separate migration because Postgres only
-- lets a new enum value be used after the transaction that adds it commits, and each migration
-- runs in one transaction.
alter type public.notification_kind add value if not exists 'pay';
