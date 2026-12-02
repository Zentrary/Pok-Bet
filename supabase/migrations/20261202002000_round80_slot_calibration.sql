-- Round 80 — calibrating the frame-multiplier engine, and what the numbers actually are.
--
-- There is no closed form for this machine: a frame value is collected only if the framed
-- symbol wins, the collected values are summed, and that sum multiplies the whole spin — so the
-- payout distribution has a long right tail and small samples lie. The paytable below was
-- settled by measuring the two halves separately, because only the base game is cheap enough to
-- sample densely:
--
--   base game        measured across five 900–2,000 round runs, normalised per pay-unit:
--                    21.7 / 25.4 / 28.9 / 25.1 / 24.1  →  mean 25.0 per unit of pay scale
--                    at the shipped scale (3.10) that is ≈ 77.6% of stake returned in base play
--   feature          buy-the-feature runs bypass the trigger, so every round is a 15-spin
--                    feature: 200 buys at 100 stake returned 353,509 → 17.7× per feature at
--                    scale 2.78, ≈ 20.5× at the shipped scale
--   trigger rate     measured 0.92% (55 features in 6,000 spins)
--
--   RTP ≈ base 77.6% + 0.0092 × 20.5 × 100 ≈ 96.4%   (buy at 22× ≈ 93%)
--
-- Honest limits: 1,000–1,500 round totals still swing between 75% and 138% because one lucky
-- feature can carry 30% of a sample on its own. Treat 96.4% as a well-supported estimate, not a
-- certified number. A real certification run needs millions of rounds, driven from a job that is
-- not bound by a single query timeout — that is the next piece of work, not something this
-- migration claims to have done.

update public.tcg_slot_paytable as t set p3 = v.p3, p4 = v.p4, p5 = v.p5
from (values
  ('coin',    0.1429, 0.3626, 1.0753), ('lantern', 0.1429, 0.3626, 1.0753),
  ('fan',     0.1788, 0.4309, 1.4331), ('cracker', 0.2155, 0.5701, 1.7928),
  ('ingot',   0.2893, 0.7171, 2.1468), ('koi',     0.4321, 1.0753, 3.5857),
  ('pagoda',  0.7171, 2.1468, 7.1637), ('dragon',  1.0761, 3.5857, 14.3210),
  ('wild',    1.4341, 5.7299, 28.6417), ('emperor', 2.1475, 7.1637, 35.8040),
  ('gong',    1.4341, 7.1637, 35.8040)
) as v(symbol, p3, p4, p5)
where t.game = 'dragon-gold' and t.symbol = v.symbol;
