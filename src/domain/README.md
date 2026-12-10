# Domain

The domain layer owns the business invariants that the infrastructure must
not replace or relax:

- a portfolio belongs to exactly one user;
- a portfolio contains at least one active position;
- portfolio weights must be positive and sum to exactly 100 percent;
- quotes are unique per asset and trading date;
- analysis may start only for a portfolio with sufficient quote history;
- reports and interpretations are created only for completed analyses;
- audit events record actor, action, entity and result.
