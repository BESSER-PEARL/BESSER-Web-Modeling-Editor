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
const ALLOWLIST = {
  // Grew with the local token, GitHub sign-in, project files and language wiring; split it along those seams.
  'packages/desktop/src/main.ts': 883,
  'packages/library/lib/besser-editor.tsx': 1168,
  'packages/library/lib/components/inspectors/agentDiagram/AgentActionEditor.tsx': 1159,
  'packages/library/lib/components/inspectors/classDiagram/ClassEditPanel.tsx': 2041,
  'packages/library/lib/components/inspectors/nnDiagram/NNComponentEditPanel.tsx': 1402,
  'packages/library/lib/components/inspectors/objectDiagram/ObjectEditPanel.tsx': 852,
  'packages/library/lib/constants.ts': 1533,
  'packages/library/lib/hooks/useStepPathEdge.ts': 998,
  'packages/library/lib/nodes/nnDiagram/nnAttributeWidgetConfig.ts': 1210,
  'packages/library/lib/store/diagramStore.ts': 1128,
  'packages/library/lib/types/nodes/NodeProps.ts': 1016,
  'packages/library/lib/utils/autoLayout.ts': 2227,
  'packages/library/lib/utils/edgePorts.ts': 1219,
  'packages/library/lib/utils/edgeUtils.ts': 1460,
  'packages/library/lib/utils/exportUtils.ts': 2031,
  'packages/library/lib/utils/versionConverter.ts': 5710,
  'packages/library/tests/round-trip/agentDiagram.test.ts': 1110,
  'packages/library/tests/round-trip/classDiagram.test.ts': 1314,
  'packages/library/tests/round-trip/nnDiagram.test.ts': 1082,
  'packages/library/tests/unit/edgeUtils.test.ts': 1633,
  'packages/library/tests/unit/versionConverter.test.ts': 1463,
  'packages/webapp/src/main/app/shell/WorkspaceShell.tsx': 1523,
  'packages/webapp/src/main/app/store/workspaceSlice.ts': 1212,
  'packages/webapp/src/main/features/agent-config/AgentConfigurationPanel.tsx': 3102,
  'packages/webapp/src/main/features/agent-config/AgentConfigYamlEditor.tsx': 1113,
  'packages/webapp/src/main/features/assistant/components/AssistantWorkspaceDrawer.tsx': 1301,
  'packages/webapp/src/main/features/assistant/hooks/useAssistantLogic.ts': 1961,
  'packages/webapp/src/main/features/assistant/hooks/useModelInjection.ts': 911,
  'packages/webapp/src/main/features/assistant/services/AssistantClient.ts': 1481,
  'packages/webapp/src/main/features/assistant/services/modifiers/ClassDiagramModifier.ts': 1380,
  'packages/webapp/src/main/features/editors/gui/GraphicalUIEditor.tsx': 2039,
  'packages/webapp/src/main/features/editors/gui/setup/setupInputBlocks.ts': 1140,
  'packages/webapp/src/main/features/editors/gui/setup/setupPageSystem.ts': 1424,
  'packages/webapp/src/main/features/editors/kg/CytoscapeCanvas.tsx': 900,
  'packages/webapp/src/main/features/editors/kg/KnowledgeGraphInspector.tsx': 1416,
  'packages/webapp/src/main/features/editors/kg/SpecsListEditor.tsx': 1172,
  'packages/webapp/src/main/features/export/bpmn-xml-exporter.ts': 818,
  'packages/webapp/src/main/features/generation/dialogs/GeneratorConfigDialogs.tsx': 1327,
  'packages/webapp/src/main/features/generation/useGeneratorExecution.ts': 1672,
  'packages/webapp/src/main/features/inter-diagram/__tests__/bpmn-to-component.test.ts': 917,
  'packages/webapp/src/main/features/inter-diagram/__tests__/component-to-deployment.test.ts': 850,
  'packages/webapp/src/main/features/inter-diagram/__tests__/lane-to-agent.test.ts': 932,
  'packages/webapp/src/main/features/inter-diagram/bpmn-to-component.ts': 822,
  'packages/webapp/src/main/features/inter-diagram/lane-to-agent.ts': 946,
  'packages/webapp/src/main/features/knowledge-graph/refine/KgRefineModal.tsx': 1012,
  'packages/webapp/src/main/features/project/ProjectHubDialog.tsx': 1198,
  'packages/webapp/src/main/features/spec-driven/hooks/__tests__/useSpecDrivenTrigger.test.tsx': 1908,
  'packages/webapp/src/main/features/spec-driven/hooks/useSpecDrivenTrigger.ts': 1578,
  'packages/webapp/src/main/shared/components/byok/__tests__/LlmKeyDialog.test.tsx': 905,
  'packages/webapp/src/main/shared/components/byok/LlmKeyDialog.tsx': 1085,
  'packages/webapp/src/main/shared/services/project-import/projectImport.ts': 846,
  'packages/webapp/src/main/shared/types/__tests__/project.test.ts': 908,
  'packages/webapp/src/main/shared/types/project.ts': 1352,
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
    errors.push(`${file}: ${lines} lines, more than its allowlisted ${allowed}. Split it instead of raising the count.`);
  } else if (lines <= MAX_LINES) {
    notices.push(`${file} is down to ${lines} lines: remove it from ALLOWLIST in scripts/check-file-size.mjs.`);
  } else if (lines < allowed) {
    notices.push(`${file} shrank to ${lines} lines: lower its count in scripts/check-file-size.mjs.`);
  }
}
for (const file of Object.keys(ALLOWLIST)) {
  if (!seen.has(file)) notices.push(`${file} no longer exists: remove it from ALLOWLIST in scripts/check-file-size.mjs.`);
}

for (const notice of notices) console.log(`::notice::${notice}`);
for (const error of errors) console.error(`::error::${error}`);
console.log(`${files.length} TypeScript files checked, ${Object.keys(ALLOWLIST).length} allowlisted.`);
process.exit(errors.length > 0 ? 1 : 0);
