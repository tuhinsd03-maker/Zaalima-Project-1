
import { useCallback, useRef, useState, type DragEvent } from 'react'
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  addEdge,
  useNodesState,
  useEdgesState,
  useReactFlow,
  type Connection,
  type Node,
  type Edge,
  type NodeProps,
} from '@xyflow/react'

import '@xyflow/react/dist/style.css'
import { validateWorkflow } from '../utils/validateWorkflow'
import { detectWorkflowLoops } from '../utils/detectWorkflowLoops'
import { apiUrl } from '../../../lib/api'

// Condition Types
type ConditionOperator =
  | 'equals'
  | 'notEquals'
  | 'greaterThan'
  | 'lessThan'
  | 'contains'
  | 'isEmpty'

type WorkflowCondition = {
  field: string
  operator: ConditionOperator
  value: string
}

type WorkflowWebhook = {
  url: string
  method: string
}

type WorkflowRetryPolicy = {
  maxAttempts: number
  baseDelayMs: number
  maxDelayMs: number
  factor: number
}

// Node Data Type
type WorkflowNodeData = {
  label: string
  description: string
  nodeType: string
  condition?: WorkflowCondition
  webhook?: WorkflowWebhook
  compensation?: WorkflowWebhook
  transformScript?: string
  retryPolicy?: WorkflowRetryPolicy
  image?: string
  commandJson?: string
  timeoutMs?: number
}

type WorkflowCanvasNode = Node<WorkflowNodeData>
export type WorkflowDocument = {
  _id: string
  name: string
  description?: string
  nodes: WorkflowCanvasNode[]
  edges: Edge[]
}

type WorkflowCanvasProps = {
  apiKey: string
  onDataChanged?: () => void
  workflowToEdit?: WorkflowDocument | null
}

// Common Node Style
const nodeStyle = {
  width: 200,
  padding: '14px',
  borderRadius: '10px',
  fontSize: '14px',
  fontWeight: 600,
  textAlign: 'center' as const,
  border: '1px solid #7564e8',
  background: '#ffffff',
  color: '#20243a',
  boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
}

// Different Node Colors
const getNodeStyle = (type: string) => {
  const colors: Record<string, string> = {
    start: '#16a34a',
    task: '#6366f1',
    email: '#0ea5e9',
    container: '#7c3aed',
    condition: '#d97706',
    end: '#dc2626',
  }

  const color = colors[type] || '#7564e8'

  return {
    ...nodeStyle,
    border: `2px solid ${color}`,
    borderLeft: `5px solid ${color}`,
  }
}

// Node Library
const nodeLibrary = [
  { type: 'start', label: 'Start', icon: 'bi-play-circle', color: '#16a34a' },
  { type: 'task', label: 'Task', icon: 'bi-gear', color: '#6366f1' },
  { type: 'email', label: 'Email', icon: 'bi-envelope', color: '#0ea5e9' },
  { type: 'container', label: 'Container', icon: 'bi-box', color: '#7c3aed' },
  { type: 'condition', label: 'Condition', icon: 'bi-diagram-3', color: '#d97706' },
  { type: 'end', label: 'End', icon: 'bi-stop-circle', color: '#dc2626' },
]

// Initial Nodes
const initialNodes: WorkflowCanvasNode[] = [
  {
    id: '1',
    position: { x: 250, y: 30 },
    data: {
      label: 'Employee Registration',
      description: 'Employee registration starts here',
      nodeType: 'start',
    },
    type: 'custom',
    style: getNodeStyle('start'),
  },
  {
    id: '2',
    position: { x: 250, y: 150 },
    data: {
      label: 'Create Employee Account',
      description: 'Create a new employee account',
      nodeType: 'task',
    },
    type: 'custom',
    style: getNodeStyle('task'),
  },
  {
    id: '3',
    position: { x: 250, y: 270 },
    data: {
      label: 'Send Welcome Email',
      description: 'Send welcome email to employee',
      nodeType: 'email',
    },
    type: 'custom',
    style: getNodeStyle('email'),
  },
  {
    id: '4',
    position: { x: 250, y: 390 },
    data: {
      label: 'Assign Department',
      description: 'Assign employee to a department',
      nodeType: 'end',
    },
    type: 'custom',
    style: getNodeStyle('end'),
  },
]

// Initial Edges
const initialEdges: Edge[] = [
  {
    id: 'e1-2',
    source: '1',
    target: '2',
    animated: true,
    style: { stroke: '#7564e8', strokeWidth: 2 },
  },
  {
    id: 'e2-3',
    source: '2',
    target: '3',
    animated: true,
    style: { stroke: '#7564e8', strokeWidth: 2 },
  },
  {
    id: 'e3-4',
    source: '3',
    target: '4',
    animated: true,
    style: { stroke: '#7564e8', strokeWidth: 2 },
  },
]

// Custom Node Component
function CustomWorkflowNode({
  data,
}: NodeProps<WorkflowCanvasNode>) {
  return (
    <div className="custom-workflow-node">
      <Handle type="target" position={Position.Top} />

      <div className="custom-node-content">
        <strong>{data.label}</strong>
        <span>{data.description || 'Workflow Step'}</span>
      </div>

      {data.nodeType === 'condition' ? (
        <>
          <Handle
            type="source"
            position={Position.Bottom}
            id="true"
            style={{
              left: '30%',
              background: '#16a34a',
            }}
          />

          <Handle
            type="source"
            position={Position.Bottom}
            id="false"
            style={{
              right: '30%',
              background: '#dc2626',
            }}
          />

          <div className="condition-branch-labels">
            <span>TRUE</span>
            <span>FALSE</span>
          </div>
        </>
      ) : (
        <Handle type="source" position={Position.Bottom} />
      )}
    </div>
  )
}

// Register Custom Node
const nodeTypes = {
  custom: CustomWorkflowNode,
}

// Drag Start
const onDragStart = (
  event: DragEvent<HTMLDivElement>,
  nodeType: string,
  label: string
) => {
  event.dataTransfer.setData('application/reactflow', nodeType)
  event.dataTransfer.setData('application/nodelabel', label)
  event.dataTransfer.effectAllowed = 'move'
}

// Main Canvas
function WorkflowCanvasContent({ apiKey, onDataChanged, workflowToEdit }: WorkflowCanvasProps) {
  const [nodes, setNodes, onNodesChange] =
    useNodesState<WorkflowCanvasNode>(workflowToEdit?.nodes ?? initialNodes)

  const [edges, setEdges, onEdgesChange] =
    useEdgesState(workflowToEdit?.edges ?? initialEdges)

  const [selectedNode, setSelectedNode] =
    useState<WorkflowCanvasNode | null>(null)

  const [validationErrors, setValidationErrors] =
    useState<string[]>([])

  const [hasValidated, setHasValidated] = useState(false)
  const [workflowName, setWorkflowName] = useState(workflowToEdit?.name ?? 'Employee Onboarding')
  const [workflowDescription, setWorkflowDescription] = useState(workflowToEdit?.description ?? 'Employee registration and account setup')
  const [savedWorkflowId, setSavedWorkflowId] = useState<string | null>(workflowToEdit?._id ?? null)
  const [isDirty, setIsDirty] = useState(!workflowToEdit)
  const [isSaving, setIsSaving] = useState(false)
  const [isRunning, setIsRunning] = useState(false)
  const [runInput, setRunInput] = useState('{}')
  const [apiMessage, setApiMessage] = useState('')

  const { screenToFlowPosition } = useReactFlow()

  const canvasRef = useRef<HTMLDivElement>(null)

  const markDirty = useCallback(() => {
    setIsDirty(true)
    setApiMessage('')
  }, [])

  const handleNodesChange = useCallback((changes: Parameters<typeof onNodesChange>[0]) => {
    onNodesChange(changes)
    if (changes.some(change => ['add', 'remove', 'replace', 'position'].includes(change.type))) markDirty()
  }, [markDirty, onNodesChange])

  const handleEdgesChange = useCallback((changes: Parameters<typeof onEdgesChange>[0]) => {
    onEdgesChange(changes)
    if (changes.some(change => ['add', 'remove', 'replace'].includes(change.type))) markDirty()
  }, [markDirty, onEdgesChange])

  // Drag Over
  const onDragOver = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
    },
    []
  )

  // Drop Node
  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault()

      const type = event.dataTransfer.getData('application/reactflow')
      const label = event.dataTransfer.getData('application/nodelabel')

      if (!type || !label || !canvasRef.current) return

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      })

      const newNode: WorkflowCanvasNode = {
        id: crypto.randomUUID(),
        type: 'custom',
        position,
        data: {
          label,
          description: `${label} workflow step`,
          nodeType: type,

          ...(type === 'condition' && {
            condition: {
              field: '',
              operator: 'equals',
              value: '',
            },
          }),
          ...(type === 'container' && {
            image: 'alpine:3.20',
            commandJson: '["echo", "hello"]',
            timeoutMs: 30000,
          }),
        },
        style: getNodeStyle(type),
      }

      setNodes((currentNodes) => [...currentNodes, newNode])
      setHasValidated(false)
      markDirty()
    },
    [markDirty, screenToFlowPosition, setNodes]
  )

  // Connect Nodes
  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((currentEdges) =>
        addEdge(connection, currentEdges)
      )

      setHasValidated(false)
      markDirty()
    },
    [markDirty, setEdges]
  )

  // Validate Workflow
  const handleValidateWorkflow = () => {
    const errors = validateWorkflow(nodes)

    const hasLoop = detectWorkflowLoops(nodes, edges)

    if (hasLoop) {
      errors.push(
        'Workflow contains a loop. Please remove circular connections.'
      )
    }

    setValidationErrors(errors)
    setHasValidated(true)

    if (errors.length === 0) {
      const workflowJSON = {
        nodes: nodes.map(({ id, type, position, data }) => ({
          id,
          type,
          position,
          data,
        })),

        edges: edges.map(
          ({ id, source, target, sourceHandle, targetHandle }) => ({
            id,
            source,
            target,
            sourceHandle,
            targetHandle,
          })
        ),
      }

      return workflowJSON
    }
    return null
  }

  const handleSaveWorkflow = async () => {
    if (!apiKey) {
      setApiMessage('Connect with a tenant API key before saving.')
      return
    }
    if (!workflowName.trim()) {
      setApiMessage('Enter a workflow name before saving.')
      return
    }
    const workflowJSON = handleValidateWorkflow()
    if (!workflowJSON) return

    setIsSaving(true)
    setApiMessage('Saving workflow…')
    try {
      const response = await fetch(apiUrl(savedWorkflowId ? `/api/workflows/${savedWorkflowId}` : '/api/workflows'), {
        method: savedWorkflowId ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey },
        body: JSON.stringify({
          name: workflowName,
          description: workflowDescription,
          ...workflowJSON,
        }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) {
        const details = Array.isArray(result.errors) ? `: ${result.errors.join(', ')}` : ''
        throw new Error(`${result.message || 'Workflow could not be saved'}${details}`)
      }
      setSavedWorkflowId(result.workflow._id)
      setIsDirty(false)
      setApiMessage('Workflow saved to the backend.')
      onDataChanged?.()
    } catch (cause) {
      setApiMessage(cause instanceof Error ? cause.message : 'Workflow could not be saved.')
    } finally {
      setIsSaving(false)
    }
  }

  const handleRunWorkflow = async () => {
    if (!apiKey) {
      setApiMessage('Connect with a tenant API key before running.')
      return
    }
    if (!savedWorkflowId || isDirty) {
      setApiMessage('Save the current workflow before running it.')
      return
    }
    let input: unknown
    try {
      input = JSON.parse(runInput)
    } catch {
      setApiMessage('Run input must be valid JSON.')
      return
    }

    setIsRunning(true)
    setApiMessage('Starting workflow execution…')
    try {
      const response = await fetch(apiUrl('/api/executions'), {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey },
        body: JSON.stringify({ workflowId: savedWorkflowId, input }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || result.message || 'Workflow execution failed.')
      setApiMessage(`Execution finished with status: ${result.execution?.status || 'unknown'}.`)
      onDataChanged?.()
    } catch (cause) {
      setApiMessage(cause instanceof Error ? cause.message : 'Workflow execution failed.')
    } finally {
      setIsRunning(false)
    }
  }

  // Update Selected Node
  const updateSelectedNode = (
    field: 'label' | 'description' | 'transformScript',
    value: string
  ) => {
    if (!selectedNode) return

    const updatedNode: WorkflowCanvasNode = {
      ...selectedNode,
      data: {
        ...selectedNode.data,
        [field]: value,
      },
    }

    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.id === selectedNode.id ? updatedNode : node
      )
    )

    setSelectedNode(updatedNode)
    setHasValidated(false)
    markDirty()
  }

  // Update Condition Configuration
  const updateCondition = <K extends keyof WorkflowCondition,>(
    field: K,
    value: WorkflowCondition[K]
  ) => {
    if (!selectedNode || selectedNode.data.nodeType !== 'condition') {
      return
    }

    const currentCondition: WorkflowCondition =
      selectedNode.data.condition ?? {
        field: '',
        operator: 'equals',
        value: '',
      }

    const updatedNode: WorkflowCanvasNode = {
      ...selectedNode,
      data: {
        ...selectedNode.data,
        condition: {
          ...currentCondition,
          [field]: value,
        },
      },
    }

    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.id === selectedNode.id ? updatedNode : node
      )
    )

    setSelectedNode(updatedNode)
    setHasValidated(false)
    markDirty()
  }

  const updateActionConfiguration = (
    action: 'webhook' | 'compensation',
    field: keyof WorkflowWebhook,
    value: string
  ) => {
    if (!selectedNode || !['task', 'email'].includes(selectedNode.data.nodeType)) {
      return
    }

    const currentConfiguration = selectedNode.data[action] ?? {
      url: '',
      method: 'POST',
    }
    const nextConfiguration = {
      ...currentConfiguration,
      [field]: value,
    }
    const updatedNode: WorkflowCanvasNode = {
      ...selectedNode,
      data: {
        ...selectedNode.data,
        [action]: nextConfiguration.url.trim() ? nextConfiguration : undefined,
      },
    }

    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.id === selectedNode.id ? updatedNode : node
      )
    )
    setSelectedNode(updatedNode)
    setHasValidated(false)
    markDirty()
  }

  const updateRetryPolicy = (retryPolicy: WorkflowRetryPolicy) => {
    if (!selectedNode) return
    const updatedNode: WorkflowCanvasNode = {
      ...selectedNode,
      data: { ...selectedNode.data, retryPolicy },
    }
    setNodes(currentNodes => currentNodes.map(node => node.id === selectedNode.id ? updatedNode : node))
    setSelectedNode(updatedNode)
    setHasValidated(false)
    markDirty()
  }

  const updateContainerConfiguration = (
    field: 'image' | 'commandJson' | 'timeoutMs',
    value: string | number
  ) => {
    if (!selectedNode || selectedNode.data.nodeType !== 'container') return
    const updatedNode: WorkflowCanvasNode = {
      ...selectedNode,
      data: { ...selectedNode.data, [field]: value },
    }
    setNodes(currentNodes => currentNodes.map(node => node.id === selectedNode.id ? updatedNode : node))
    setSelectedNode(updatedNode)
    setHasValidated(false)
    markDirty()
  }

  return (
    <div className="workflow-builder">

      {/* Left Node Sidebar */}
      <aside className="node-sidebar">
        <div style={{ padding: '12px', marginBottom: '14px', border: '1px solid #e5e1f5', borderRadius: 8 }}>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 5 }}>
            Workflow name
            <input value={workflowName} onChange={event => { setWorkflowName(event.target.value); markDirty() }}
              style={{ display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 5, padding: 8 }} />
          </label>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 600, margin: '10px 0 5px' }}>
            Description
            <input value={workflowDescription} onChange={event => { setWorkflowDescription(event.target.value); markDirty() }}
              style={{ display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 5, padding: 8 }} />
          </label>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 600, margin: '10px 0 5px' }}>
            Run input (JSON)
            <textarea rows={3} value={runInput} onChange={event => setRunInput(event.target.value)}
              style={{ display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 5, padding: 8, fontFamily: 'monospace' }} />
          </label>
          <button className="create-button" disabled={isSaving} onClick={() => void handleSaveWorkflow()}
            style={{ width: '100%', marginTop: 8 }}>
            {isSaving ? 'Saving…' : savedWorkflowId ? 'Save Changes' : 'Save Workflow'}
          </button>
          <button className="view-button" disabled={!savedWorkflowId || isDirty || isRunning}
            onClick={() => void handleRunWorkflow()} style={{ width: '100%', marginTop: 7 }}>
            {isRunning ? 'Running…' : 'Run Saved Workflow'}
          </button>
          {apiMessage && <p role="status" style={{ fontSize: 12, marginBottom: 0 }}>{apiMessage}</p>}
        </div>
        <h3>Node Library</h3>

        <p className="node-sidebar-description">
          Drag nodes to the canvas
        </p>

        <div className="node-library-list">
          {nodeLibrary.map((node) => (
            <div
              className="node-library-item"
              key={node.type}
              draggable
              onDragStart={(event) =>
                onDragStart(event, node.type, node.label)
              }
            >
              <span
                className="node-library-icon"
                style={{ color: node.color }}
              >
                <i className={`bi ${node.icon}`} />
              </span>

              <span>{node.label}</span>
            </div>
          ))}
        </div>

        <button
          className="create-button"
          onClick={handleValidateWorkflow}
          style={{ marginTop: '20px', width: '100%' }}
        >
          Validate Workflow
        </button>

        {hasValidated && validationErrors.length > 0 && (
          <div
            style={{
              marginTop: '15px',
              color: '#dc2626',
              fontSize: '12px',
            }}
          >
            <strong>Validation Errors:</strong>

            {validationErrors.map((error, index) => (
              <p key={index}>{error}</p>
            ))}
          </div>
        )}

        {hasValidated && validationErrors.length === 0 && (
          <p
            style={{
              marginTop: '15px',
              color: '#16a34a',
              fontSize: '12px',
            }}
          >
            Workflow validation passed!
          </p>
        )}
      </aside>

      {/* Canvas Area */}
      <div
        className="workflow-canvas-area"
        ref={canvasRef}
        onDrop={onDrop}
        onDragOver={onDragOver}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={handleNodesChange}
          onEdgesChange={handleEdgesChange}
          onConnect={onConnect}
          onNodeClick={(_, node) =>
            setSelectedNode(node as WorkflowCanvasNode)
          }
          onPaneClick={() => setSelectedNode(null)}
          fitView
          nodesDraggable
          nodesConnectable
          deleteKeyCode="Delete"
          defaultEdgeOptions={{
            animated: true,
            style: {
              stroke: '#7564e8',
              strokeWidth: 2,
            },
          }}
        >
          <Background />
          <Controls />
          <MiniMap />
        </ReactFlow>
      </div>

      {/* Right Configuration Panel */}
      {selectedNode && (
        <aside
          style={{
            width: '260px',
            minWidth: '260px',
            padding: '18px',
            background: '#ffffff',
            borderLeft: '1px solid #e5e7eb',
            overflowY: 'auto',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '20px',
            }}
          >
            <h3 style={{ fontSize: '16px', margin: 0 }}>
              Node Configuration
            </h3>

            <button
              onClick={() => setSelectedNode(null)}
              style={{
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
                fontSize: '20px',
              }}
            >
              ×
            </button>
          </div>

          {/* Node Type */}
          <div style={{ marginBottom: '18px' }}>
            <label
              style={{
                display: 'block',
                fontSize: '13px',
                fontWeight: 600,
                marginBottom: '8px',
              }}
            >
              Node Type
            </label>

            <div
              style={{
                padding: '10px',
                background: '#f5f4fa',
                borderRadius: '7px',
                fontSize: '13px',
                textTransform: 'capitalize',
              }}
            >
              {selectedNode.data.nodeType}
            </div>
          </div>

          {/* Node Name */}
          <div style={{ marginBottom: '18px' }}>
            <label
              style={{
                display: 'block',
                fontSize: '13px',
                fontWeight: 600,
                marginBottom: '8px',
              }}
            >
              Node Name
            </label>

            <input
              type="text"
              value={selectedNode.data.label}
              onChange={(event) =>
                updateSelectedNode('label', event.target.value)
              }
              style={{
                width: '100%',
                padding: '10px',
                border: '1px solid #dcd8f5',
                borderRadius: '7px',
                outlineColor: '#7564e8',
                boxSizing: 'border-box',
              }}
            />
          </div>

          {/* Description */}
          <div style={{ marginBottom: '18px' }}>
            <label
              style={{
                display: 'block',
                fontSize: '13px',
                fontWeight: 600,
                marginBottom: '8px',
              }}
            >
              Description
            </label>

            <textarea
              rows={4}
              value={selectedNode.data.description}
              onChange={(event) =>
                updateSelectedNode('description', event.target.value)
              }
              style={{
                width: '100%',
                padding: '10px',
                border: '1px solid #dcd8f5',
                borderRadius: '7px',
                outlineColor: '#7564e8',
                resize: 'vertical',
                boxSizing: 'border-box',
              }}
            />
          </div>

          {(selectedNode.data.nodeType === 'task' ||
            selectedNode.data.nodeType === 'email') && (
            <>
              <div style={{ marginBottom: '18px' }}>
                <h4 style={{ marginBottom: '12px' }}>Transformation Script</h4>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: '8px',
                  }}
                >
                  JavaScript (optional)
                </label>
                <textarea
                  rows={5}
                  placeholder="return { ...input, approved: true };"
                  value={selectedNode.data.transformScript ?? ''}
                  onChange={(event) =>
                    updateSelectedNode('transformScript', event.target.value)
                  }
                  style={{
                    width: '100%',
                    padding: '10px',
                    border: '1px solid #dcd8f5',
                    borderRadius: '7px',
                    boxSizing: 'border-box',
                    resize: 'vertical',
                    fontFamily: 'monospace',
                  }}
                />
                <small style={{ display: 'block', marginTop: '6px', color: '#6b7280' }}>
                  Runs with time, memory, input, output, and log limits.
                </small>
              </div>

              <div style={{ marginBottom: '18px' }}>
                <h4 style={{ marginBottom: '8px' }}>Webhook Retry Policy</h4>
                <label style={{ display: 'block', fontSize: '13px', marginBottom: '6px' }}>
                  Maximum attempts (1–8)
                </label>
                <input type="number" min={1} max={8}
                  value={selectedNode.data.retryPolicy?.maxAttempts ?? 4}
                  onChange={(event) => updateRetryPolicy({
                    maxAttempts: Math.max(1, Math.min(8, Number(event.target.value) || 1)),
                    baseDelayMs: selectedNode.data.retryPolicy?.baseDelayMs ?? 1000,
                    maxDelayMs: selectedNode.data.retryPolicy?.maxDelayMs ?? 30000,
                    factor: selectedNode.data.retryPolicy?.factor ?? 2,
                  })}
                  style={{ width: '100%', padding: '8px', boxSizing: 'border-box' }} />
                <small style={{ color: '#6b7280' }}>Transient network errors and HTTP 408, 429, 500, 502, 503, and 504 use exponential backoff with jitter.</small>
              </div>

              <div style={{ marginBottom: '18px' }}>
                <h4 style={{ marginBottom: '12px' }}>Webhook Action</h4>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: '8px',
                  }}
                >
                  HTTPS URL (optional)
                </label>
                <input
                  type="url"
                  placeholder="https://api.example.com/action"
                  value={selectedNode.data.webhook?.url ?? ''}
                  onChange={(event) =>
                    updateActionConfiguration('webhook', 'url', event.target.value)
                  }
                  style={{
                    width: '100%',
                    padding: '10px',
                    border: '1px solid #dcd8f5',
                    borderRadius: '7px',
                    boxSizing: 'border-box',
                  }}
                />
                <select
                  aria-label="Webhook method"
                  value={selectedNode.data.webhook?.method ?? 'POST'}
                  onChange={(event) =>
                    updateActionConfiguration('webhook', 'method', event.target.value)
                  }
                  style={{
                    width: '100%',
                    marginTop: '8px',
                    padding: '10px',
                    border: '1px solid #dcd8f5',
                    borderRadius: '7px',
                  }}
                >
                  {['POST', 'PUT', 'PATCH', 'DELETE', 'GET'].map((method) => (
                    <option key={method} value={method}>{method}</option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: '18px' }}>
                <h4 style={{ marginBottom: '12px' }}>Compensation Action</h4>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: '8px',
                  }}
                >
                  HTTPS URL (optional)
                </label>
                <input
                  type="url"
                  placeholder="https://api.example.com/undo"
                  value={selectedNode.data.compensation?.url ?? ''}
                  onChange={(event) =>
                    updateActionConfiguration('compensation', 'url', event.target.value)
                  }
                  style={{
                    width: '100%',
                    padding: '10px',
                    border: '1px solid #dcd8f5',
                    borderRadius: '7px',
                    boxSizing: 'border-box',
                  }}
                />
                <select
                  aria-label="Compensation method"
                  value={selectedNode.data.compensation?.method ?? 'POST'}
                  onChange={(event) =>
                    updateActionConfiguration('compensation', 'method', event.target.value)
                  }
                  style={{
                    width: '100%',
                    marginTop: '8px',
                    padding: '10px',
                    border: '1px solid #dcd8f5',
                    borderRadius: '7px',
                  }}
                >
                  {['POST', 'PUT', 'PATCH', 'DELETE', 'GET'].map((method) => (
                    <option key={method} value={method}>{method}</option>
                  ))}
                </select>
              </div>
            </>
          )}

          {selectedNode.data.nodeType === 'container' && (
            <div style={{ marginBottom: '18px' }}>
              <h4 style={{ marginBottom: '12px' }}>Kubernetes Container Sandbox</h4>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '8px' }}>
                Container image
              </label>
              <input
                type="text"
                placeholder="alpine:3.20"
                value={selectedNode.data.image ?? ''}
                onChange={event => updateContainerConfiguration('image', event.target.value)}
                style={{ width: '100%', padding: '10px', border: '1px solid #dcd8f5', borderRadius: '7px', boxSizing: 'border-box' }}
              />
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, margin: '12px 0 8px' }}>
                Command (JSON array)
              </label>
              <textarea
                rows={3}
                placeholder={'["echo", "hello"]'}
                value={selectedNode.data.commandJson ?? ''}
                onChange={event => updateContainerConfiguration('commandJson', event.target.value)}
                style={{ width: '100%', padding: '10px', border: '1px solid #dcd8f5', borderRadius: '7px', boxSizing: 'border-box', fontFamily: 'monospace' }}
              />
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, margin: '12px 0 8px' }}>
                Timeout (milliseconds)
              </label>
              <input
                type="number"
                min={1}
                max={300000}
                value={selectedNode.data.timeoutMs ?? 30000}
                onChange={event => updateContainerConfiguration('timeoutMs', Number(event.target.value))}
                style={{ width: '100%', padding: '10px', border: '1px solid #dcd8f5', borderRadius: '7px', boxSizing: 'border-box' }}
              />
              <small style={{ display: 'block', marginTop: '7px', color: '#6b7280' }}>
                Runs as a restricted Kubernetes Job with a read-only root filesystem and resource limits. Network isolation requires a NetworkPolicy-capable cluster CNI.
              </small>
            </div>
          )}

          {/* Condition Configuration */}
          {selectedNode.data.nodeType === 'condition' && (
            <div style={{ marginBottom: '18px' }}>
              <h4 style={{ marginBottom: '15px' }}>
                Condition Configuration
              </h4>

              {/* Field Name */}
              <div style={{ marginBottom: '18px' }}>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: '8px',
                  }}
                >
                  Field Name
                </label>

                <input
                  type="text"
                  placeholder="e.g. department"
                  value={selectedNode.data.condition?.field ?? ''}
                  onChange={(event) =>
                    updateCondition('field', event.target.value)
                  }
                  style={{
                    width: '100%',
                    padding: '10px',
                    border: '1px solid #dcd8f5',
                    borderRadius: '7px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              {/* Operator */}
              <div style={{ marginBottom: '18px' }}>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: '8px',
                  }}
                >
                  Operator
                </label>

                <select
                  value={
                    selectedNode.data.condition?.operator ?? 'equals'
                  }
                  onChange={(event) =>
                    updateCondition(
                      'operator',
                      event.target.value as ConditionOperator
                    )
                  }
                  style={{
                    width: '100%',
                    padding: '10px',
                    border: '1px solid #dcd8f5',
                    borderRadius: '7px',
                    boxSizing: 'border-box',
                  }}
                >
                  <option value="equals">Equals</option>
                  <option value="notEquals">Not Equals</option>
                  <option value="greaterThan">Greater Than</option>
                  <option value="lessThan">Less Than</option>
                  <option value="contains">Contains</option>
                  <option value="isEmpty">Is Empty</option>
                </select>
              </div>

              {/* Comparison Value */}
              <div style={{ marginBottom: '18px' }}>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: '8px',
                  }}
                >
                  Comparison Value
                </label>

                <input
                  type="text"
                  placeholder="e.g. Engineering"
                  value={selectedNode.data.condition?.value ?? ''}
                  onChange={(event) =>
                    updateCondition('value', event.target.value)
                  }
                  style={{
                    width: '100%',
                    padding: '10px',
                    border: '1px solid #dcd8f5',
                    borderRadius: '7px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>
          )}
        </aside>
      )}
    </div>
  )
}

// Workflow Canvas Wrapper
function WorkflowCanvas(props: WorkflowCanvasProps) {
  return (
    <ReactFlowProvider>
      <WorkflowCanvasContent {...props} />
    </ReactFlowProvider>
  )
}

export default WorkflowCanvas
