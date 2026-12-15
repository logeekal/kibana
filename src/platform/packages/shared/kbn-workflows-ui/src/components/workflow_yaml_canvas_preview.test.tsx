/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { I18nProvider } from '@kbn/i18n-react';
import type { WorkflowGraphCanvasProps } from './workflow_graph';
import { WorkflowYamlCanvasPreview } from './workflow_yaml_canvas_preview';
import { WorkflowsUiServicesProvider } from '../context';
import { createMockWorkflowsUiServices } from '../context/__mocks__/mocks';

jest.mock('@kbn/code-editor', () => ({
  ...jest.requireActual('@kbn/code-editor'),
  CodeEditor: ({ value, dataTestSubj }: { value: string; dataTestSubj?: string }) => (
    <pre data-test-subj={dataTestSubj}>{value}</pre>
  ),
}));

// Expose the selectable nodes without requiring React Flow's layout measurements in jsdom.
jest.mock('./workflow_graph/lazy_workflow_graph_canvas', () => ({
  WorkflowGraphCanvasWithoutProvider: ({ transformed, onStepSelect }: WorkflowGraphCanvasProps) => (
    <div data-test-subj="graph">
      {Object.entries(transformed?.nodeRefs ?? {}).map(([id, ref]) => (
        <button key={id} type="button" onClick={() => onStepSelect(id)}>
          {ref.kind === 'step' ? ref.stepName : ref.triggerType}
        </button>
      ))}
    </div>
  ),
}));

const yaml = `# Preserve the original YAML, including comments.
name: Example
triggers:
  - type: manual
steps:
  - name: log_message
    type: console
    with:
      message: 'hello'
`;

function renderPreview(source: string, showGraph = true) {
  return render(
    <I18nProvider>
      <WorkflowsUiServicesProvider services={createMockWorkflowsUiServices()}>
        <WorkflowYamlCanvasPreview yaml={source} showGraph={showGraph} />
      </WorkflowsUiServicesProvider>
    </I18nProvider>
  );
}

describe('WorkflowYamlCanvasPreview', () => {
  it('should start in the graph and preserve the source across view changes', () => {
    renderPreview(yaml);
    expect(screen.getByText('log_message')).toBeInTheDocument();
    expect(screen.queryByTestId('workflowYamlCanvasPreview-yaml')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('workflowEditorViewToggle-yaml'));
    expect(screen.queryByTestId('graph')).not.toBeInTheDocument();
    expect(screen.getByTestId('workflowYamlCanvasPreview-yaml').textContent).toBe(yaml);
    fireEvent.click(screen.getByTestId('workflowEditorViewToggle-graph'));
    expect(screen.getByText('log_message')).toBeInTheDocument();
  });

  it.each([
    ['incomplete YAML', 'steps: ['],
    ['a scalar', 'not a workflow'],
    ['a steps mapping', 'steps: { name: log_message }'],
    ['a triggers mapping', 'triggers: { type: manual }'],
  ])('should display the original source without a graph toggle for %s', (_, source) => {
    renderPreview(source);
    expect(screen.getByTestId('workflowYamlCanvasPreview-yaml').textContent).toBe(source);
    expect(screen.queryByTestId('graph')).not.toBeInTheDocument();
    expect(screen.queryByTestId('workflowEditorViewToggle-graph')).not.toBeInTheDocument();
  });

  it('should hide the entire bottom bar for YAML-only previews', () => {
    renderPreview(yaml, false);
    expect(screen.queryByTestId('graph')).not.toBeInTheDocument();
    expect(screen.getByTestId('workflowYamlCanvasPreview-yaml').textContent).toBe(yaml);
    expect(screen.queryByTestId('workflowDetailBottomBar')).not.toBeInTheDocument();
  });

  it('should focus the trigger details and close them with Escape', () => {
    renderPreview(yaml);
    fireEvent.click(screen.getByText('manual'));
    const details = screen.getByTestId('workflowYamlCanvasPreview-stepFlyout');
    expect(details).toHaveFocus();
    expect(details).toHaveTextContent('Manual');
    expect(details).toHaveTextContent('type: manual');
    fireEvent.keyDown(details, { key: 'Escape' });
    expect(details).not.toBeInTheDocument();
    expect(screen.getByTestId('graph')).toBeInTheDocument();
  });

  it('should open the full YAML from a read-only step and dismiss the details', () => {
    renderPreview(yaml);
    fireEvent.click(screen.getByText('log_message'));
    const details = screen.getByTestId('workflowYamlCanvasPreview-stepFlyout');
    expect(details).toHaveTextContent('Log Message');
    expect(details).toHaveTextContent('name: log_message');
    expect(screen.queryByTestId('workflowVisualEditorFlyoutRunStep')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('workflowVisualEditorFlyoutOpenInYaml'));
    expect(details).not.toBeInTheDocument();
    expect(screen.getByTestId('workflowYamlCanvasPreview-yaml').textContent).toBe(yaml);
  });
});
