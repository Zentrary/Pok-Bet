-- Round 49: one name per rarity tier (owner request).
-- The rare and secret tiers carried dual names ("แรร์ / โฮโล", "ซีเคร็ต / ไฮเปอร์") that read
-- as two tiers everywhere they surfaced — card labels, filters, the upgrade/trade-up boards
-- and the admin screens all render name_th/name_en from this table, so renaming here fixes
-- the whole site (user + admin) in one place. Codes, colours and sort order are untouched.
update public.tcg_rarity_tiers set name_th = 'แรร์', name_en = 'Rare' where code = 'rare';
update public.tcg_rarity_tiers set name_th = 'ซีเคร็ต', name_en = 'Secret' where code = 'secret';
