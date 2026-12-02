![](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)
![](https://make.fun/badge/nonogram-solver-01-run-20261202/belski21-growl/makefun-nonogram-solver-01-run-20261202/rank.svg)
![](https://make.fun/badge/nonogram-solver-01-run-20261202/belski21-growl/makefun-nonogram-solver-01-run-20261202/reward.svg)
https://make.fun/bounty/nonogram-solver-01-run-20261202

# Nonogram solver

One program (`main.ts`, Node 22, stdlib only) that answers all 10 instances
of a set in a single run: it reads `/input/<id>/puzzle.txt` and writes
`/output/<id>/solution.txt` (`#` filled, `.` empty, one line per row).

Method: exact line solving (forward/backward DP over block placements)
propagated to a fixed point, full probing (try each unknown cell both ways,
rule out contradictions), then depth-first search branching on the most
constrained line's first unknown cell. All budgets are counted in work
(line solves / search nodes), never in wall-clock time, so two executions
on the same set write byte-identical output.

Practice set score: 600,000 / 1,000,000 (6 of 10 solved: all instances up
to 40-50 a side; the four 60-70 random puzzles resist this search — the
kit's own reference solver also fails them at 2,000,000 work). House
baseline line-guess 1.0.0 scores 200,000 on the same practice set.
Total wall on the practice set: ~7 s of the 60 s budget.
