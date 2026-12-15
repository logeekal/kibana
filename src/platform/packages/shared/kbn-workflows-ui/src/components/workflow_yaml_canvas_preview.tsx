/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import { EuiFocusTrap, useEuiTheme } from '@elastic/eui';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parse, stringify } from 'yaml';
import {
  getStepByNameFromNestedSteps,
  getTriggerName,
  transformWorkflowToGraph,
  type WorkflowYaml,
} from '@kbn/workflows';
import { TypeIcon } from './step_icons';
import {
  ReactFlowProvider,
  type RenderStepIcon,
  WorkflowDetailBottomBar,
  type WorkflowDetailBottomBarView,
  WorkflowGraphCanvasWithoutProvider,
  WorkflowVisualEditorFlyout,
  type WorkflowVisualEditorFlyoutTarget,
} from './workflow_graph';
import { useWorkflowsUiServices } from '../context';
import { WorkflowYamlPreview } from '../library/components/template_yaml_preview';

interface WorkflowYamlCanvasPreviewProps {
  yaml: string;
  showGraph: boolean;
}

/**
 * Read-only graph and YAML preview. Render inside WorkflowsUiServicesProvider
 * with workflowsExtensions and triggersActionsUi for labels and icons.
 */
export function WorkflowYamlCanvasPreview({ yaml, showGraph }: WorkflowYamlCanvasPreviewProps) {
  const state = useWorkflowPreviewState();
  return (
    <div
      css={{ position: 'relative', width: '100%', height: '100%', minHeight: 400 }}
      data-test-subj="workflowYamlCanvasPreview"
    >
      <WorkflowPreview
        state={state}
        yaml={yaml}
        showGraph={showGraph}
        yamlTestSubj="workflowYamlCanvasPreview-yaml"
        flyoutTestSubj="workflowYamlCanvasPreview-stepFlyout"
      />
    </div>
  );
}

interface WorkflowPreviewState {
  previewView: WorkflowDetailBottomBarView;
  setPreviewView: (view: WorkflowDetailBottomBarView) => void;
  selectedGraphStepId: string | undefined;
  setSelectedGraphStepId: (id: string | undefined) => void;
}

// The host keeps the selected view and node while a different template loads.
export function useWorkflowPreviewState(): WorkflowPreviewState {
  const [previewView, setPreviewView] = useState<WorkflowDetailBottomBarView>('graph');
  const [selectedGraphStepId, setSelectedGraphStepId] = useState<string | undefined>();
  return { previewView, setPreviewView, selectedGraphStepId, setSelectedGraphStepId };
}

interface WorkflowPreviewProps extends WorkflowYamlCanvasPreviewProps {
  state: WorkflowPreviewState;
  /** Templates graph the original body even when install form values change the displayed YAML. */
  graphWorkflow?: WorkflowYaml;
  onViewChange?: (view: WorkflowDetailBottomBarView) => void;
  className?: string;
  yamlTestSubj: string;
  flyoutTestSubj: string;
}

function parseWorkflowForGraph(yaml: string, getTriggerLabel: (type: string) => string) {
  try {
    const workflow: WorkflowYaml = parse(yaml);
    if (
      !workflow ||
      typeof workflow !== 'object' ||
      (workflow.steps !== undefined && !Array.isArray(workflow.steps)) ||
      (workflow.triggers !== undefined && !Array.isArray(workflow.triggers))
    ) {
      return undefined;
    }
    return { workflow, transformed: transformWorkflowToGraph(workflow, getTriggerLabel) };
  } catch {
    // An incomplete attachment can still be viewed as source while it streams in.
    return undefined;
  }
}

export function WorkflowPreview({
  state: { previewView, setPreviewView, selectedGraphStepId, setSelectedGraphStepId },
  yaml,
  showGraph,
  graphWorkflow,
  onViewChange,
  className,
  yamlTestSubj,
  flyoutTestSubj,
}: WorkflowPreviewProps) {
  const { euiTheme } = useEuiTheme();
  const flyoutPanelRef = useRef<HTMLDivElement | null>(null);
  const { workflowsExtensions } = useWorkflowsUiServices();
  const getTriggerLabel = useCallback(
    (triggerType: string) =>
      getTriggerName(triggerType, workflowsExtensions.getTriggerDefinition(triggerType)?.title),
    [workflowsExtensions]
  );
  const source = graphWorkflow ?? yaml;
  const graph = useMemo(() => {
    if (!showGraph) return undefined;
    return typeof source === 'string'
      ? parseWorkflowForGraph(source, getTriggerLabel)
      : { workflow: source, transformed: transformWorkflowToGraph(source, getTriggerLabel) };
  }, [showGraph, source, getTriggerLabel]);
  const activePreviewView = graph ? previewView : 'yaml';
  const changePreviewView = useCallback(
    (view: WorkflowDetailBottomBarView) => {
      if (view !== previewView) {
        setPreviewView(view);
        onViewChange?.(view);
      }
    },
    [previewView, setPreviewView, onViewChange]
  );

  const selectedPreviewTarget = useMemo<WorkflowVisualEditorFlyoutTarget | undefined>(() => {
    if (!selectedGraphStepId || !graph) {
      return undefined;
    }

    const { workflow, transformed } = graph;
    const ref = transformed.nodeRefs[selectedGraphStepId];
    if (!ref) {
      return undefined;
    }

    if (ref.kind === 'trigger') {
      const trigger = workflow.triggers?.[ref.triggerIndex];
      if (!trigger) {
        return undefined;
      }

      return {
        kind: 'trigger',
        triggerType: ref.triggerType,
        triggerLabel: getTriggerLabel(ref.triggerType),
        yamlSnippet: stringify({ triggers: [trigger] }).trimEnd(),
      };
    }

    const step = getStepByNameFromNestedSteps(workflow.steps, ref.stepName);
    if (!step) {
      return undefined;
    }

    return {
      kind: 'step',
      stepName: ref.stepName,
      stepType: step.type,
      yamlSnippet: stringify([step]).trimEnd(),
    };
  }, [getTriggerLabel, selectedGraphStepId, graph]);

  const renderStepIcon = useCallback<RenderStepIcon>(({ stepType, isTrigger, size, color }) => {
    return (
      <TypeIcon type={stepType} kind={isTrigger ? 'trigger' : 'step'} size={size} color={color} />
    );
  }, []);

  const closeGraphPreviewTarget = useCallback(
    () => setSelectedGraphStepId(undefined),
    [setSelectedGraphStepId]
  );
  const openGraphTargetInYaml = useCallback(() => {
    changePreviewView('yaml');
    closeGraphPreviewTarget();
  }, [changePreviewView, closeGraphPreviewTarget]);
  const handleFlyoutKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeGraphPreviewTarget();
      }
    },
    [closeGraphPreviewTarget]
  );

  useEffect(() => {
    if (selectedPreviewTarget) {
      flyoutPanelRef.current?.focus();
    }
  }, [selectedPreviewTarget]);

  return (
    <>
      <div className={className} css={{ height: '100%' }}>
        {activePreviewView === 'graph' && graph ? (
          <ReactFlowProvider>
            <WorkflowGraphCanvasWithoutProvider
              workflow={graph.workflow}
              transformed={graph.transformed}
              isYamlValid={true}
              selectedStepId={selectedGraphStepId}
              onStepSelect={setSelectedGraphStepId}
              canRunSteps={false}
              renderStepIcon={renderStepIcon}
              fitView={true}
              fitViewOptions={{ padding: 0.35, minZoom: 0.2, maxZoom: 1.2 }}
              showZoomControls={true}
            />
          </ReactFlowProvider>
        ) : (
          <WorkflowYamlPreview yaml={yaml} height="100%" data-test-subj={yamlTestSubj} />
        )}
      </div>
      {showGraph ? (
        <WorkflowDetailBottomBar
          editorView={activePreviewView}
          showViewToggle={Boolean(graph)}
          onEditorViewChange={changePreviewView}
          disableAutoCollapse={true}
        />
      ) : null}
      {activePreviewView === 'graph' && selectedPreviewTarget ? (
        <EuiFocusTrap returnFocus>
          <div
            ref={flyoutPanelRef}
            tabIndex={-1}
            onKeyDown={handleFlyoutKeyDown}
            css={{
              position: 'absolute',
              top: euiTheme.size.s,
              right: euiTheme.size.s,
              bottom: euiTheme.size.s,
              width: 420,
              maxWidth: `calc(100% - ${euiTheme.size.base})`,
              zIndex: euiTheme.levels.flyout,
              boxShadow:
                '0 0 2px 0 rgba(43, 57, 79, 0.16), 0 4px 13px 0 rgba(43, 57, 79, 0.12), 0 8px 17px 0 rgba(43, 57, 79, 0.07)',
              borderRadius: euiTheme.border.radius.medium,
              overflow: 'hidden',
              outline: 'none',
            }}
            data-test-subj={flyoutTestSubj}
          >
            <WorkflowVisualEditorFlyout
              target={selectedPreviewTarget}
              editorYaml={yaml}
              canExecuteWorkflow={false}
              isYamlValid={true}
              onClose={closeGraphPreviewTarget}
              onOpenInYaml={openGraphTargetInYaml}
              renderStepIcon={renderStepIcon}
            />
          </div>
        </EuiFocusTrap>
      ) : null}
    </>
  );
}
