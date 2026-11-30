import { promises as fs } from 'node:fs'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { listOperations, runOperation } from '../core/operations.js'
import { toErrorPayload } from '../core/errors.js'
import { createServices } from '../core/services.js'
import { readPackageVersion } from '../core/version.js'

const MAX_INLINE_IMAGE_BYTES = 4 * 1024 * 1024

const services = createServices()

const server = new Server(
  { name: 'easyeditor', title: 'EasyEditor', version: readPackageVersion() },
  {
    capabilities: { tools: {} },
    instructions: 'EasyEditor is a motion graphics and video editor. Call get_api_guide first, then create or open a project, build layers, animate them, check the result with render_frame and finish with export_video.'
  }
)

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: listOperations().map(op => ({
    name: op.name,
    description: op.description,
    inputSchema: op.inputSchema,
    annotations: { readOnlyHint: op.readOnly, destructiveHint: op.destructive, openWorldHint: op.name.includes('youtube') }
  }))
}))

async function imageContent(filePath) {
  const data = await fs.readFile(filePath)
  if (data.byteLength > MAX_INLINE_IMAGE_BYTES) return []
  return [{ type: 'image', data: data.toString('base64'), mimeType: 'image/png' }]
}

server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
  const { name, arguments: args } = request.params
  const progressToken = request.params._meta?.progressToken
  const onProgress = progressToken === undefined
    ? undefined
    : (progress) => extra.sendNotification({ method: 'notifications/progress', params: { progressToken, progress, total: 100 } }).catch(() => {})
  try {
    const result = await runOperation(name, args, services, { onProgress })
    const content = [{ type: 'text', text: JSON.stringify(result, null, 2) }]
    if (name === 'render_frame' && result.imagePath) content.push(...await imageContent(result.imagePath))
    return { content }
  } catch (err) {
    const payload = toErrorPayload(err)
    if (payload.status >= 500 && payload.code === 'internal_error') console.error(`[easyeditor-mcp] ${name} failed:`, err)
    return { isError: true, content: [{ type: 'text', text: `${payload.code}: ${payload.message}` }] }
  }
})

await server.connect(new StdioServerTransport())
