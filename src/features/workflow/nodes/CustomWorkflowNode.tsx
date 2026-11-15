
import { Handle, Position, type NodeProps, type Node } from '@xyflow/react'

type WorkflowNodeData = {
  label: string
}

function CustomWorkflowNode({
  data,
}: NodeProps<Node<WorkflowNodeData>>) {
  return (
    <div className="custom-workflow-node">
      <Handle type="target" position={Position.Top} />

      <div className="custom-node-content">
        <strong>{data.label}</strong>
        <span>Workflow Step</span>
      </div>

      <Handle type="source" position={Position.Bottom} />
    </div>
  )
}

export default CustomWorkflowNode
