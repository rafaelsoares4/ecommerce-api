import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { denyRev } from './rev-guard.ts';

/** O comando do hook em `.claude/agents/rev.md`. Se falhar, o `|| exit 2` de lá nega a chamada. */
const call = JSON.parse(readFileSync(0, 'utf8')) as {
  tool_name: string;
  tool_input: unknown;
  cwd?: string;
};
const root = resolve(import.meta.dirname, '../..');
const reason = denyRev(root, call.tool_name, call.tool_input, call.cwd);
if (reason) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  );
}
