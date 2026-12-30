
import type { Node } from '@xyflow/react'

type WorkflowNodeData = {
  label: string
  description: string
  nodeType: string
  image?: string
  commandJson?: string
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

    if (node.data.nodeType === 'container') {
      if (!node.data.image?.trim()) {
        errors.push('Container node needs an image.')
      }
      try {
        const command = JSON.parse(node.data.commandJson ?? '')
        if (!Array.isArray(command) || command.length < 1 || command.length > 32 ||
          !command.every((part) => typeof part === 'string')) {
          errors.push('Container command must be a JSON array of up to 32 strings.')
        }
      } catch {
        errors.push('Container command must be valid JSON.')
      }
    }
  })

  return errors
}
