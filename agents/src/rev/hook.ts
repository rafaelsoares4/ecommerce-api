import { readFileSync } from 'node:fs';
import { REPO_ROOT } from '../core/paths.ts';
import { denyRev } from './guard/index.ts';

/** O comando do hook em `.claude/agents/rev.md`. Se falhar, o `|| exit 2` de lá nega a chamada. */
const call = JSON.parse(readFileSync(0, 'utf8')) as {
  tool_name: string;
  tool_input: unknown;
  cwd?: string;
};
const reason = denyRev(REPO_ROOT, call.tool_name, call.tool_input, call.cwd);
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
