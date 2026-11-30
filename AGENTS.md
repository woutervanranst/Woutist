# Agent Instructions

## Git commits

Commit regularly and make **one commit per fix or feature** (keep unrelated changes in separate commits).

Follow [Arlo's Git notation](https://github.com/lexler/conversation-router-kata/blob/main/docs/commit-notation.md):

```
<risk> <intention> <description>
```

### Intention codes

| Code | Intention |
| --- | --- |
| `F` | feature |
| `B` | bugfix |
| `r` | refactoring |
| `t` | test-only |
| `e` | development environment |
| `d` | documentation |

### Risk codes

| Code | Risk |
| --- | --- |
| `.` | Completely certain it cannot break production |
| `-` | Whole system verified with comprehensive (unit) testing, before and after this change |
| `!` | This behavior change is verified with automated tests |
| `@` | No verification |

- Use `***` for a probably-broken checkpoint.
- `e` (development environment) changes are always `.` — they cannot break production, regardless of how much testing was done.

### Examples

```
. d Update TODO
. t Add test for recurring reminder alignment
- r extract date alignment helper
! F show trailing next-month days in MonthCalendar
! B align recurring task reminder with regenerated due date
```
