-- Round 64 fix: tcg_game_rounds_game_check predates Baccarat/Lootbox, so every
-- real-mode round in the two new games died on the history insert (HTTP 400) —
-- demo mode never touches the table, which is why phones (demo) seemed fine
-- while desktop (real points) errored on every open.
alter table public.tcg_game_rounds drop constraint tcg_game_rounds_game_check;
alter table public.tcg_game_rounds add constraint tcg_game_rounds_game_check
  check (game = any (array['tradeup','casebreak','crash','exchange','mines','plinko','limbo','dice','wheel','keno','coinflip','hilo','tower','blackjack','chicken','baccarat','lootbox']));
