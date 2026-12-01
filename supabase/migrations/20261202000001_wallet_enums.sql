-- Enum additions live in their own migration: a new enum value cannot be
-- used in the same transaction that adds it.
alter type public.withdrawal_status add value if not exists 'processing';
alter type public.withdrawal_status add value if not exists 'failed';
alter type public.transaction_type add value if not exists 'wallet_topup';
create type public.wallet_entry_type as enum (
  'topup', 'ride_payment', 'ride_earning', 'withdrawal', 'withdrawal_reversal',
  'refund', 'adjustment', 'cancellation_fee_payment', 'cancellation_fee_earning');
