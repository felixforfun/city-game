# PLAYBOOK FEEDBACK

Concerns or suggested improvements to `playbook/` go here (one entry per concern).

## 2026-12-24 R15 ("one task per session") conflicts with the loop
- The loop says "Continue with the next task. Stop at gates.", but R15 says end the session after one task card. Following R15 literally makes the agent stop after every A0 task, which reads as unnecessary checkpoints.
- Human instruction (2026-12-24): keep working task after task in one session until a gate, a needed decision or a blocker. Suggestion: drop R15 or reword it to "one task at a time" (the loop already says that).

