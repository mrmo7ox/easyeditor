export class ApiError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

export const invalid = (message) => new ApiError('invalid_input', message, 400)

export const notFound = (kind, id) => new ApiError('not_found', `${kind} "${id}" was not found`, 404)

export const conflict = (message) => new ApiError('conflict', message, 409)

export function toErrorPayload(err) {
  if (err instanceof ApiError) return { code: err.code, message: err.message, status: err.status }
  return { code: 'internal_error', message: 'The operation failed unexpectedly. Check the API server log for details.', status: 500 }
}
