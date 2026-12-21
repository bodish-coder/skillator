# Spec — expense filing

## Source

Product manager, 2026-12-22, corridor brief recorded here only.

> Anyone can file one, but it needs the staff id and whole cents.

## Requirements

- R1  Any staff member may file an expense.
- R2  Every entry carries the filer's staff id.
- R3  Amounts are whole cents, never a float.

## Out of scope

- Multi-currency support in v1.

## Assumptions

1. **R3 — USD cents.** Wrong currency breaks Finance approval thresholds.

## Trace

| Id | Requirement | Satisfied by | Evidence |
|----|-------------|--------------|----------|
| R1 | any staff may file | `src/expense/file.ts` | `tests/expense_file.test.ts` |
| R2 | staff id required | `src/expense/file.ts` | `tests/expense_staff_id.test.ts` |
| R3 | whole cents | `src/expense/amount.ts` | `tests/expense_cents.test.ts` |