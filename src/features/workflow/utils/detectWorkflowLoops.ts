
import type { Edge, Node } from '@xyflow/react'

export const detectWorkflowLoops = (
  nodes: Node[],
  edges: Edge[]
): boolean => {
  const graph: Record<string, string[]> = {}

  nodes.forEach((node) => {
    graph[node.id] = []
  })

  edges.forEach((edge) => {
    graph[edge.source]?.push(edge.target)
  })

  const visited = new Set<string>()
  const recursionStack = new Set<string>()

  const hasCycle = (nodeId: string): boolean => {
    visited.add(nodeId)
    recursionStack.add(nodeId)

    for (const neighbor of graph[nodeId] || []) {
      if (!visited.has(neighbor)) {
        if (hasCycle(neighbor)) return true
      } else if (recursionStack.has(neighbor)) {
        return true
      }
    }

    recursionStack.delete(nodeId)
    return false
  }

  for (const node of nodes) {
    if (!visited.has(node.id)) {
      if (hasCycle(node.id)) return true
    }
  }

  return false
}
