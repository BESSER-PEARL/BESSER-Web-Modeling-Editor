/**
 * A class diagram from a SQL script or a UML drawing: the file or the pasted text goes to the backend, and what it
 * answers becomes a new, arranged diagram of the open project. What the backend left out is shown in the dialog.
 */
import type { UMLModel } from '@besser/wme';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const textToDomainModel = vi.hoisted(() => vi.fn());
const layoutModel = vi.hoisted(() => vi.fn(async (model: object) => ({ ...model, arranged: true })));
const success = vi.hoisted(() => vi.fn());

vi.mock('../../../shared/api/conversion', () => ({ textToDomainModel }));
vi.mock('@besser/wme', async (importOriginal) => ({ ...(await importOriginal<object>()), layoutModel }));
vi.mock('react-toastify', () => ({ toast: { success } }));
vi.mock('../../../app/store/hooks', () => ({ useAppDispatch: () => vi.fn(async () => undefined) }));

import { ApiError } from '../../../shared/api/api-client';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, getReferencedDiagram, MAX_DIAGRAMS_PER_TYPE, type BesserProject } from '../../../shared/types/project';
import { TextImportDialog } from '../TextImportDialog';

const model = { version: '4.0.0', type: 'ClassDiagram', nodes: [{ id: 'a' }], edges: [], assessments: {} };
const button = () => screen.getByRole('button', { name: 'Import' });
const paste = (text: string) =>
  fireEvent.change(screen.getByLabelText('Or paste the text'), { target: { value: text } });

let project: BesserProject;
let saved: BesserProject | undefined;
const onOpenChange = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  project = createDefaultProject('Shop', '', '');
  project.diagrams.ClassDiagram[0].model = { ...model, nodes: [{ id: 'drawn' }] } as never;
  saved = undefined;
  vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockImplementation(() => project);
  vi.spyOn(ProjectStorageRepository, 'loadProject').mockImplementation(() => project);
  vi.spyOn(ProjectStorageRepository, 'saveProject').mockImplementation((next) => {
    saved = next;
  });
  render(<TextImportDialog open onOpenChange={onOpenChange} />);
});

describe('TextImportDialog', () => {
  it('takes the place of the class diagram while nothing is drawn there, which the pages use', async () => {
    textToDomainModel.mockResolvedValue({ title: 'shop', model, warnings: null });
    project.diagrams.ClassDiagram[0].model = { ...model, nodes: [] } as never;
    paste('CREATE TABLE a (n int);');
    fireEvent.click(button());

    await waitFor(() => expect(saved).toBeDefined());
    expect(saved!.diagrams.ClassDiagram).toHaveLength(1);
    expect(saved!.diagrams.ClassDiagram[0]).toMatchObject({ id: project.diagrams.ClassDiagram[0].id, title: 'shop' });
    expect(getReferencedDiagram(saved!, saved!.diagrams.GUINoCodeDiagram[0], 'ClassDiagram')?.title).toBe('shop');
  });

  it('adds a dropped file as a new, arranged class diagram and opens it', async () => {
    textToDomainModel.mockResolvedValue({ title: 'shop', model, warnings: null });
    project.currentDiagramType = 'GUINoCodeDiagram';
    expect(button()).toBeDisabled();
    const file = new File(['CREATE TABLE a (n int);'], 'shop.sql');
    fireEvent.drop(screen.getByRole('dialog'), { dataTransfer: { files: [file] } });
    expect(screen.getByText('shop.sql')).toBeVisible();
    fireEvent.click(button());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(textToDomainModel).toHaveBeenCalledWith(file);
    const diagrams = saved!.diagrams.ClassDiagram;
    expect(diagrams).toHaveLength(project.diagrams.ClassDiagram.length + 1);
    expect(diagrams.at(-1)).toMatchObject({ title: 'shop', model: { arranged: true, nodes: [{ id: 'a' }] } });
    expect(saved!.currentDiagramIndices.ClassDiagram).toBe(diagrams.length - 1);
    expect(saved!.currentDiagramType).toBe('ClassDiagram');
    expect(success).toHaveBeenCalledWith('"shop" was imported.');
  });

  it('leaves the pages on the class diagram they used, also when they name none', async () => {
    textToDomainModel.mockResolvedValue({ title: 'shop', model, warnings: null });
    project.diagrams.GUINoCodeDiagram = [{ ...project.diagrams.GUINoCodeDiagram[0], references: undefined }];
    project.diagrams.ClassDiagram[0].model = {
      ...project.diagrams.ClassDiagram[0].model,
      ...model,
    } as unknown as UMLModel;
    paste('CREATE TABLE a (n int);');
    fireEvent.click(button());

    await waitFor(() => expect(saved).toBeDefined());
    expect(saved!.diagrams.GUINoCodeDiagram[0].references?.ClassDiagram).toBe(project.diagrams.ClassDiagram[0].id);
  });

  it('lets the pages of a new project use the imported diagram, not the empty one it came with', async () => {
    textToDomainModel.mockResolvedValue({ title: 'shop', model, warnings: null });
    project.diagrams.ClassDiagram[0].model = { ...model, nodes: [] } as never;
    paste('CREATE TABLE a (n int);');
    fireEvent.click(button());

    await waitFor(() => expect(saved).toBeDefined());
    for (const user of [saved!.diagrams.GUINoCodeDiagram[0], saved!.diagrams.ObjectDiagram[0]]) {
      expect(getReferencedDiagram(saved!, user, 'ClassDiagram')?.title).toBe('shop');
    }
  });

  it('gives a second pasted text a name of its own', async () => {
    textToDomainModel.mockResolvedValue({ title: 'Imported diagram', model, warnings: null });
    project.diagrams.ClassDiagram[0].title = 'Imported diagram';
    paste('CREATE TABLE a (n int);');
    fireEvent.click(button());

    await waitFor(() => expect(saved).toBeDefined());
    expect(saved!.diagrams.ClassDiagram.at(-1)?.title).toBe('Imported diagram 2');
  });

  it('sends a pasted text, and lists what the diagram does not hold until it is closed', async () => {
    textToDomainModel.mockResolvedValue({
      title: 'Imported diagram',
      model,
      warnings: [{ code: 'left-out', message: "The database's views were left out: open_orders" }],
    });
    paste('CREATE TABLE a (n int);');
    fireEvent.click(button());

    expect(await screen.findByText("The database's views were left out: open_orders")).toBeVisible();
    const sent = textToDomainModel.mock.calls[0][0] as File;
    expect(sent.name).toBe('Imported diagram.txt');
    expect(sent.size).toBe('CREATE TABLE a (n int);'.length); // jsdom's File has no text()
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('says why a text cannot be read, and keeps it', async () => {
    textToDomainModel.mockRejectedValue(new ApiError(400, 'HTTP 400', 'No table was found.'));
    paste('hello');
    fireEvent.click(button());

    expect(await screen.findByRole('alert')).toHaveTextContent('No table was found.');
    expect(screen.getByLabelText('Or paste the text')).toHaveValue('hello');
    expect(saved).toBeUndefined();
  });

  it('refuses a file of another kind before it is sent', () => {
    fireEvent.change(screen.getByTestId('text-import-file'), { target: { files: [new File(['x'], 'photo.png')] } });
    expect(screen.getByRole('alert')).toHaveTextContent('"photo.png" is not a SQL, PlantUML or draw.io file.');
    expect(button()).toBeDisabled();
  });

  it('does not send a file for which the project has no room', async () => {
    project.diagrams.ClassDiagram = Array.from({ length: MAX_DIAGRAMS_PER_TYPE }, (_, index) => ({
      ...project.diagrams.ClassDiagram[0],
      id: `d${index}`,
    }));
    paste('CREATE TABLE a (n int);');
    fireEvent.click(button());
    expect(await screen.findByRole('alert')).toHaveTextContent('maximum');
    expect(textToDomainModel).not.toHaveBeenCalled();
  });
});
