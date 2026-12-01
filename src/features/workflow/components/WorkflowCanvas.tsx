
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

// Node Data Type
type WorkflowNodeData = {
  label: string
  description: string
  nodeType: string
  condition?: WorkflowCondition
}

type WorkflowCanvasNode = Node<WorkflowNodeData>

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
function WorkflowCanvasContent() {
  const [nodes, setNodes, onNodesChange] =
    useNodesState<WorkflowCanvasNode>(initialNodes)

  const [edges, setEdges, onEdgesChange] =
    useEdgesState(initialEdges)

  const [selectedNode, setSelectedNode] =
    useState<WorkflowCanvasNode | null>(null)

  const [validationErrors, setValidationErrors] =
    useState<string[]>([])

  const [hasValidated, setHasValidated] = useState(false)

  const { screenToFlowPosition } = useReactFlow()

  const canvasRef = useRef<HTMLDivElement>(null)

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
        },
        style: getNodeStyle(type),
      }

      setNodes((currentNodes) => [...currentNodes, newNode])
      setHasValidated(false)
    },
    [screenToFlowPosition, setNodes]
  )

  // Connect Nodes
  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((currentEdges) =>
        addEdge(connection, currentEdges)
      )

      setHasValidated(false)
    },
    [setEdges]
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

      console.log(
        'Validated Workflow JSON:',
        JSON.stringify(workflowJSON, null, 2)
      )
    }
  }

  // Update Selected Node
  const updateSelectedNode = (
    field: 'label' | 'description',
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
  }

  return (
    <div className="workflow-builder">

      {/* Left Node Sidebar */}
      <aside className="node-sidebar">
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
          onNodesChange={onNodesChange}
          onEdgesChange={(changes) => {
            onEdgesChange(changes)
            setHasValidated(false)
          }}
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
function WorkflowCanvas() {
  return (
    <ReactFlowProvider>
      <WorkflowCanvasContent />
    </ReactFlowProvider>
  )
}

export default WorkflowCanvas
