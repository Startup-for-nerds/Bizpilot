004_expenses_upgrade.sql.NOT_USED is an alternative expense migration that was found in supabase/migrations.
It defines the same constraint name (expenses_recurrence_valid) on different columns (is_recurring / recurrence_interval)
as 004_expenses_and_receipts.sql, so running both breaks recurring expenses. It was moved here so it cannot be run by accident.
Do not run it. If you already ran it, run supabase/migrations/004b_repair_expense_recurrence.sql.
