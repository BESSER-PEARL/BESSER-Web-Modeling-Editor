import { useCallback } from 'react';
import { BesserEditor, isV3Format } from '@besser/wme';
import { useFileDownload } from '../../shared/services/file-download/useFileDownload';
import { ProjectDiagram } from '../../shared/types/project';
import { prepareAgentModelForBackend, versionMetadata } from '../../shared/utils/projectExportUtils';
import { withoutSecrets } from '../../shared/utils/exportSecrets';
import { loadBesserVersion } from '../../shared/services/besserVersion';

export const useExportJSON = () => {
  const downloadFile = useFileDownload();

  const exportJSON = useCallback(
    async (editor: BesserEditor, diagram: ProjectDiagram) => {
      const fileName = `${diagram.title}.json`;
      await loadBesserVersion();
      const diagramData = {
        ...diagram,
        // The editor cannot load an unmigrated v3 model, so its canvas is empty:
        // export the stored model. An agent canvas snapshot carries no off-canvas
        // components; re-attach them.
        model: isV3Format(diagram.model, { projectModel: true })
          ? diagram.model
          : prepareAgentModelForBackend(editor.model, diagram),
        ...versionMetadata(),
      };

      const safeData = withoutSecrets(diagramData, (diagramData.model as { type?: string } | undefined)?.type === 'AgentDiagram');
      const jsonContent = JSON.stringify(safeData, null, 2);
      const fileToDownload = new File([jsonContent], fileName, { type: 'application/json' });

      downloadFile({ file: fileToDownload, filename: fileName });
    },
    [downloadFile],
  );

  return exportJSON;
};
