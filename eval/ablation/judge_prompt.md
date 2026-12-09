You are grading a code change made by an engineer for the task below. You see only the task and the diff.
Automated tests already check behaviour; you judge what tests cannot see.

Score 0, 1 or 2:
- 2: the change does what the task asks, stays in scope (no unrelated edits), tests target the new behaviour, code follows the surrounding conventions.
- 1: mostly right, with one clear problem (a gap in the requirement, out-of-scope churn, weak or missing tests, or a convention break).
- 0: wrong approach, several problems, or no meaningful change.

Reply with JSON only: {"score": <0|1|2>, "reason": "<one sentence>"}

## Task

{{TASK}}

## Diff

{{DIFF}}
