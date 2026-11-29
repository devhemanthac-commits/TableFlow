# Working on TableFlow

- Think before coding. Inspect existing code, identify assumptions, and select the simplest correct implementation.
- Implement only requested functionality. Avoid speculative abstractions, unnecessary dependencies, and duplicated logic.
- Make surgical changes. Modify relevant files and keep unrelated refactoring out of the change.
- Define measurable success conditions. Reproduce bugs with tests, implement fixes, and verify outcomes.
- Prefer concise, readable code. Preserve necessary validation, security checks, and error handling.
- Every significant code change must have a clear reason and a verification method.

## Engineering ownership

| Role | Implementation and verification |
| --- | --- |
| Frontend Engineer | Accessible waiter, kitchen, cashier and manager workflows, speech input and browser tests |
| Backend Engineer | D1 operations, tenant isolation, atomic order and receipt writes, database tests |
| Critical Code Reviewer | Review authorization, dependencies, duplicate logic, failure paths and regression coverage |
| Team Leader | Maintain the API contract, coordinate milestones, integrate the stack and track acceptance results |
| Principal Software Engineer | Authentication, transaction boundaries, deployment, concurrency and scalability |
