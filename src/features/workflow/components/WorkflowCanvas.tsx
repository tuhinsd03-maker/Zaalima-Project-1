
import { useCallback } from 'react'
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  type Connection,
} from '@xyflow/react'

import '@xyflow/react/dist/style.css'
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

const initialNodes = [
  {
    id: '1',
    position: { x: 250, y: 30 },
    data: { label: 'Employee Registration' },
    type: 'input',
    style: nodeStyle,
  },
  {
    id: '2',
    position: { x: 250, y: 150 },
    data: { label: 'Create Employee Account' },
    style: nodeStyle,
  },
  {
    id: '3',
    position: { x: 250, y: 270 },
    data: { label: 'Send Welcome Email' },
    style: nodeStyle,
  },
  {
    id: '4',
    position: { x: 250, y: 390 },
    data: { label: 'Assign Department' },
    type: 'output',
    style: nodeStyle,
  },
]

const initialEdges = [
  { id: 'e1-2', source: '1', target: '2', animated: true,style:{stroke:'#7564e8',strokeWidth:2} },
  { id: 'e2-3', source: '2', target: '3', animated: true,style:{stroke:'#7564e8',strokeWidth:2} },
  { id: 'e3-4', source: '3', target: '4', animated: true,style:{stroke:'#7564e8',strokeWidth:2} },
]

function WorkflowCanvas() {
  const [nodes, setNodes, onNodesChange] =
    useNodesState(initialNodes)

  const [edges, setEdges, onEdgesChange] =
    useEdgesState(initialEdges)

  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((currentEdges) =>
        addEdge(connection, currentEdges)
      )
    },
    [setEdges]
  )

  return (
    <div style={{ width: '100%', height: '600px' }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        fitView
        nodesDraggable
        nodesConnectable
      >
        <Background />
        <Controls />
        <MiniMap />
      </ReactFlow>
    </div>
  )
}

export default WorkflowCanvas
