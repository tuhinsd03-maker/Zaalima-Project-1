
import type { Node } from '@xyflow/react'

type WorkflowNodeData = {
  label: string
  description: string
  nodeType: string
}

export const validateWorkflow = (
  nodes: Node<WorkflowNodeData>[]
): string[] => {
  const errors: string[] = []

  if (nodes.length === 0) {
    errors.push('Workflow must contain at least one node.')
    return errors
  }

  const startNodes = nodes.filter(
    (node) => node.data.nodeType === 'start'
  )

  const endNodes = nodes.filter(
    (node) => node.data.nodeType === 'end'
  )

  if (startNodes.length !== 1) {
    errors.push('Workflow must contain exactly one Start node.')
  }

  if (endNodes.length !== 1) {
    errors.push('Workflow must contain exactly one End node.')
  }

  nodes.forEach((node) => {
    if (!node.data.label.trim()) {
      errors.push(`${node.data.nodeType} node name cannot be empty.`)
    } else if (node.data.label.trim().length < 3) {
      errors.push(`${node.data.nodeType} node name must be at least 3 characters.`)
    }
  })

  return errors
}
