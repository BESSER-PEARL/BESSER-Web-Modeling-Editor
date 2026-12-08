#!/usr/bin/env node
/**
 * File-size ratchet: fails when a TypeScript file (.ts/.tsx) under packages/
 * is longer than MAX_LINES, unless ALLOWLIST names it, and then when it is
 * longer than its listed count. Run by CI and by `npm run check:file-size`.
 *
 * Allowlisted files may only shrink: when one does, lower its count (or drop
 * it once it is under MAX_LINES) in the same commit; the check says when.
 * Split a growing file along its seams instead of raising its count.
 * Generated files (any `generated/` folder) are not counted.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_LINES = 800;

// path (from the repository root) -> its line count when it was listed.
// Raised on the develop 34dcb36a merge for upstream growth only (#334): useAssistantLogic
// 2207 -> 2215 (contract warnings in the auto-fix check), useSpecDrivenTrigger 1822 -> 1841
// (the backend's rejection detail, tool_finished events), specDrivenSlice.test listed at 901
// (#334's tool status and dropped/lost event tests).
const ALLOWLIST = {
  'packages/library/lib/besser-editor.tsx': 1233,
  'packages/library/lib/components/inspectors/agentDiagram/AgentActionEditor.tsx': 1169,
  'packages/library/lib/components/inspectors/classDiagram/ClassEditPanel.tsx': 2041,
  'packages/library/lib/components/inspectors/nnDiagram/NNComponentEditPanel.tsx': 1402,
  'packages/library/lib/components/inspectors/objectDiagram/ObjectEditPanel.tsx': 852,
  'packages/library/lib/constants.ts': 1548,
  'packages/library/lib/hooks/useStepPathEdge.ts': 998,
  'packages/library/lib/nodes/nnDiagram/nnAttributeWidgetConfig.ts': 1210,
  'packages/library/lib/store/diagramStore.ts': 1128,
  'packages/library/lib/types/nodes/NodeProps.ts': 1025,
  'packages/library/lib/utils/autoLayout.ts': 2227,
  'packages/library/lib/utils/edgePorts.ts': 1219,
  'packages/library/lib/utils/edgeUtils.ts': 1449,
  'packages/library/lib/utils/exportUtils.ts': 2035,
  'packages/library/lib/utils/versionConverter.ts': 4288,
  'packages/library/tests/round-trip/agentDiagram.test.ts': 1110,
  'packages/library/tests/round-trip/classDiagram.test.ts': 1314,
  'packages/library/tests/round-trip/nnDiagram.test.ts': 1080,
  'packages/library/tests/support/v4ToV3.ts': 1696,
  'packages/library/tests/unit/componentBindings.test.tsx': 1123,
  'packages/library/tests/unit/edgeUtils.test.ts': 1633,
  'packages/library/tests/unit/versionConverter.test.ts': 1563,
  'packages/webapp/src/main/app/shell/WorkspaceShell.tsx': 1243,
  'packages/webapp/src/main/app/store/workspaceSlice.ts': 1338,
  'packages/webapp/src/main/features/agent-config/AgentConfigYamlEditor.tsx': 1113,
  'packages/webapp/src/main/features/assistant/components/AssistantWorkspaceDrawer.tsx': 1351,
  'packages/webapp/src/main/features/assistant/hooks/useAssistantLogic.ts': 2215,
  'packages/webapp/src/main/features/assistant/hooks/useModelInjection.ts': 923,
  'packages/webapp/src/main/features/assistant/services/AssistantClient.ts': 1480,
  'packages/webapp/src/main/features/assistant/services/modifiers/ClassDiagramModifier.ts': 1469,
  'packages/webapp/src/main/features/editors/diagram-tabs/__tests__/DiagramTabs.test.tsx': 817,
  'packages/webapp/src/main/features/editors/gui/setup/setupInputBlocks.ts': 1140,
  'packages/webapp/src/main/features/editors/gui/setup/setupPageSystem.ts': 1248,
  'packages/webapp/src/main/features/editors/kg/SpecsListEditor.tsx': 1168,
  'packages/webapp/src/main/features/export/bpmn-xml-exporter.ts': 818,
  'packages/webapp/src/main/features/generation/dialogs/GeneratorConfigDialogs.tsx': 1216,
  'packages/webapp/src/main/features/generation/useGeneratorExecution.ts': 1753,
  'packages/webapp/src/main/features/github/hooks/__tests__/useSpecDrivenGithubPush.test.ts': 837,
  'packages/webapp/src/main/features/inter-diagram/__tests__/bpmn-to-component.test.ts': 967,
  'packages/webapp/src/main/features/inter-diagram/__tests__/component-to-deployment.test.ts': 882,
  'packages/webapp/src/main/features/inter-diagram/__tests__/lane-to-agent.test.ts': 952,
  'packages/webapp/src/main/features/inter-diagram/bpmn-to-component.ts': 824,
  'packages/webapp/src/main/features/inter-diagram/lane-to-agent.ts': 956,
  'packages/webapp/src/main/features/knowledge-graph/refine/KgRefineModal.tsx': 1012,
  'packages/webapp/src/main/features/project/ProjectHubDialog.tsx': 1212,
  'packages/webapp/src/main/features/spec-driven/hooks/__tests__/useSpecDrivenTrigger.test.tsx': 2064,
  'packages/webapp/src/main/features/spec-driven/hooks/useSpecDrivenTrigger.ts': 1841,
  'packages/webapp/src/main/features/spec-driven/state/__tests__/specDrivenSlice.test.ts': 901,
  'packages/webapp/src/main/shared/components/byok/LlmKeyDialog.tsx': 1031,
  'packages/webapp/src/main/shared/components/byok/__tests__/LlmKeyDialog.test.tsx': 905,
  'packages/webapp/src/main/shared/services/project-import/projectImport.ts': 888,
  'packages/webapp/src/main/shared/traceability/traceRecorder.ts': 1343,
  'packages/webapp/src/main/shared/traceability/traceStore.ts': 1163,
  'packages/webapp/src/main/shared/types/__tests__/project.test.ts': 1005,
  'packages/webapp/src/main/shared/types/project.ts': 1458,
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'packages/'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\n')
  .filter((file) => /\.tsx?$/.test(file) && !file.includes('/generated/'));

const lineCount = (file) => {
  const text = readFileSync(join(root, file), 'utf8');
  if (text.length === 0) return 0;
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
};

const errors = [];
const notices = [];
const seen = new Set();
for (const file of files) {
  let lines;
  try {
    lines = lineCount(file);
  } catch {
    continue; // listed by git but deleted in the working tree
  }
  const allowed = ALLOWLIST[file];
  if (allowed === undefined) {
    if (lines > MAX_LINES) {
      errors.push(`${file}: ${lines} lines, over the ${MAX_LINES}-line limit. Split it.`);
    }
    continue;
  }
  seen.add(file);
  if (lines > allowed) {
    errors.push(
      `${file}: ${lines} lines, more than its allowlisted ${allowed}. Split it instead of raising the count.`,
    );
  } else if (lines <= MAX_LINES) {
    notices.push(`${file} is down to ${lines} lines: remove it from ALLOWLIST in scripts/check-file-size.mjs.`);
  } else if (lines < allowed) {
    notices.push(`${file} shrank to ${lines} lines: lower its count in scripts/check-file-size.mjs.`);
  }
}
for (const file of Object.keys(ALLOWLIST)) {
  if (!seen.has(file))
    notices.push(`${file} no longer exists: remove it from ALLOWLIST in scripts/check-file-size.mjs.`);
}

for (const notice of notices) console.log(`::notice::${notice}`);
for (const error of errors) console.error(`::error::${error}`);
console.log(`${files.length} TypeScript files checked, ${Object.keys(ALLOWLIST).length} allowlisted.`);
process.exit(errors.length > 0 ? 1 : 0);
