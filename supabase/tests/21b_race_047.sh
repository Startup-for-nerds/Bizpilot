#!/usr/bin/env bash
# Migration 047, finding 2: two payments for the same balance at the same moment must not overpay.
# Run ONLY against a fresh scratch database (00_supabase_stubs.sql, then every migration incl. 047). NEVER live.
#
#   bash supabase/tests/21b_race_047.sh [database] [port]        (defaults: bizpilot_build, 5433)
#
# Each race opens two real psql sessions. Session 1 pays and then holds its transaction open for 3 seconds;
# session 2 starts 1 second later and pays the same thing. After 047 session 2 waits on the row lock, then sees
# session 1's payment and is refused. Without 047 both commit and the sale/purchase is overpaid.
#   race 1  add_sale_payment      both pay the full 1000 balance   -> 1 payment, amount_paid = amount
#   race 2  add_purchase_payment  both pay the full 1000 balance   -> 1 payment, amount_paid = amount
#   race 3  direct insert into sale_payments (service role / SQL editor path, the trigger backstop), 600 + 600
#   race 4  direct insert into purchase_payments, 600 + 600        -> 1 payment, amount_paid = 600 (no deadlock)
# Exit code 0 only when every check passes.

DB=${1:-bizpilot_build}
PORT=${2:-5433}
PSQL=${PSQL:-/c/Users/HP/pgsql17/pgsql/bin/psql.exe}
run() { "$PSQL" -h localhost -p "$PORT" -U postgres -d "$DB" -X -q -v ON_ERROR_STOP=1 "$@"; }
OWNER=00000000-0000-0000-0000-0000000f2b01
LOGIN="set role authenticated; select set_config('request.jwt.claims', '{\"sub\":\"$OWNER\",\"role\":\"authenticated\"}', false);"
TMP=$(mktemp -d)
FAILS=0

# ---- seed: one owner, one shop, one product, two sales and two purchases of 1000 each (as the app records them)
run -At <<SQL > "$TMP/ids" || { echo "SEED FAILED"; exit 2; }
reset role;
delete from public.businesses where name = 'Race 047 Shop';
insert into auth.users (id, email) values ('$OWNER', 'race047-owner@test.local') on conflict (id) do nothing;
$LOGIN
select (public.create_business('Race 047 Shop', 'Retail')).id \gset biz_
reset role;
insert into public.products (business_id, item_type, name, selling_price, cost_price, track_stock, stock_qty, created_by)
  values (:'biz_id', 'product', 'Race Rice', 1000, 500, true, 100, '$OWNER') returning id \gset prod_
$LOGIN
select 'S1=' || (public.create_sale(:'biz_id', null, current_date, 'Cash', 0, 0, null, jsonb_build_array(jsonb_build_object('product_id', :'prod_id', 'quantity', 1, 'unit_price', 1000)))).id;
select 'S2=' || (public.create_sale(:'biz_id', null, current_date, 'Cash', 0, 0, null, jsonb_build_array(jsonb_build_object('product_id', :'prod_id', 'quantity', 1, 'unit_price', 1000)))).id;
select 'P1=' || (public.create_purchase(:'biz_id', null, current_date, 'RACE-P1', 0, 'Cash', null, jsonb_build_array(jsonb_build_object('product_id', :'prod_id', 'quantity', 2, 'unit_cost', 500)))).id;
select 'P2=' || (public.create_purchase(:'biz_id', null, current_date, 'RACE-P2', 0, 'Cash', null, jsonb_build_array(jsonb_build_object('product_id', :'prod_id', 'quantity', 2, 'unit_cost', 500)))).id;
select 'BIZ=' || :'biz_id';
SQL
eval "$(grep '=' "$TMP/ids")"
[ -n "$S1" ] && [ -n "$S2" ] && [ -n "$P1" ] && [ -n "$P2" ] || { echo "SEED FAILED: $(cat "$TMP/ids")"; exit 2; }

# race NAME FIRST_SQL SECOND_SQL TABLE ID EXPECT_PAID PAYMENT_TABLE FK
race() {
  local name=$1 sql1=$2 sql2=$3 tbl=$4 id=$5 expect=$6 ptbl=$7 fk=$8
  run -c "begin" -c "$sql1" -c "select pg_sleep(3)" -c "commit" > "$TMP/$name.1" 2>&1 &
  local p1=$!
  sleep 1
  run -c "begin" -c "$sql2" -c "commit" > "$TMP/$name.2" 2>&1 &
  local p2=$!
  wait $p1; local rc1=$?
  wait $p2; local rc2=$?
  local got
  got=$(run -At -c "select s.amount || '|' || s.amount_paid || '|' || (select count(*) from public.$ptbl p where p.$fk = s.id) || '|' || (select coalesce(sum(amount), 0) from public.$ptbl p where p.$fk = s.id) from public.$tbl s where s.id = '$id'")
  IFS='|' read -r amount paid n sum <<< "$got"
  local ok=1
  [ "$rc1" = 0 ] || ok=0                                         # first payment must go through
  [ "$rc2" != 0 ] || ok=0                                        # second must be refused
  [ "$n" = 1 ] || ok=0                                           # exactly one payment row
  [ "$paid" = "$expect" ] && [ "$sum" = "$expect" ] || ok=0      # amount_paid matches the payment rows
  local err2
  err2=$(grep -m1 'ERROR' "$TMP/$name.2" | sed 's/^.*ERROR: *//')
  if [ $ok = 1 ]; then echo "PASS  $name: 1 payment, paid $paid of $amount; second refused: $err2"
  else FAILS=$((FAILS + 1)); echo "FAIL  $name: rc1=$rc1 rc2=$rc2 rows=$n amount_paid=$paid sum=$sum amount=$amount (expected 1 row, paid $expect)"
       echo "      session 1: $(tr '\n' ' ' < "$TMP/$name.1")"; echo "      session 2: $(tr '\n' ' ' < "$TMP/$name.2")"; fi
}

PAY_SALE="$LOGIN select (public.add_sale_payment('$S1', 1000, 'Cash', current_date)).amount_paid;"
race "sale-rpc-full-balance" "$PAY_SALE" "$PAY_SALE" sales "$S1" 1000.00 sale_payments sale_id
PAY_PUR="$LOGIN select (public.add_purchase_payment('$P1', 1000, 'Cash', current_date)).amount_paid;"
race "purchase-rpc-full-balance" "$PAY_PUR" "$PAY_PUR" purchases "$P1" 1000.00 purchase_payments purchase_id
INS_SALE="insert into public.sale_payments (business_id, sale_id, amount, method, paid_at, created_by) values ('$BIZ', '$S2', 600, 'Cash', current_date, '$OWNER');"
race "sale-direct-insert-backstop" "$INS_SALE" "$INS_SALE" sales "$S2" 600.00 sale_payments sale_id
INS_PUR="insert into public.purchase_payments (business_id, purchase_id, amount, method, paid_at, created_by) values ('$BIZ', '$P2', 600, 'Cash', current_date, '$OWNER');"
race "purchase-direct-insert-backstop" "$INS_PUR" "$INS_PUR" purchases "$P2" 600.00 purchase_payments purchase_id

rm -rf "$TMP"
if [ $FAILS = 0 ]; then echo "ALL 4 RACES PASSED"; exit 0; else echo "$FAILS RACE(S) FAILED"; exit 1; fi
