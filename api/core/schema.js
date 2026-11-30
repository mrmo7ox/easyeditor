import { invalid } from './errors.js'

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const typeOf = (value) => {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

const matchesType = (value, type) => {
  const actual = typeOf(value)
  if (type === 'integer') return actual === 'number' && Number.isInteger(value)
  return actual === type
}

const isSchemaObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value)

function validateNumber(schema, value, path) {
  if (!Number.isFinite(value)) throw invalid(`${path} must be a finite number`)
  if (schema.minimum !== undefined && value < schema.minimum) throw invalid(`${path} must be >= ${schema.minimum}`)
  if (schema.maximum !== undefined && value > schema.maximum) throw invalid(`${path} must be <= ${schema.maximum}`)
  if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) throw invalid(`${path} must be > ${schema.exclusiveMinimum}`)
  return value
}

function validateString(schema, value, path) {
  if (schema.minLength !== undefined && value.length < schema.minLength) throw invalid(`${path} must have at least ${schema.minLength} characters`)
  if (schema.maxLength !== undefined && value.length > schema.maxLength) throw invalid(`${path} must have at most ${schema.maxLength} characters`)
  if (schema.pattern && !new RegExp(schema.pattern).test(value)) throw invalid(`${path} has an invalid format`)
  return value
}

function validateArray(schema, value, path) {
  if (schema.minItems !== undefined && value.length < schema.minItems) throw invalid(`${path} must have at least ${schema.minItems} items`)
  if (schema.maxItems !== undefined && value.length > schema.maxItems) throw invalid(`${path} must have at most ${schema.maxItems} items`)
  return schema.items ? value.map((item, i) => validate(schema.items, item, `${path}[${i}]`)) : [...value]
}

function validateObject(schema, value, path) {
  const result = {}
  for (const key of schema.required || []) {
    if (value[key] === undefined) throw invalid(`${path}.${key} is required`)
  }
  for (const [key, item] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) throw invalid(`${path}.${key} is not an allowed key`)
    if (item === undefined) continue
    const propertySchema = schema.properties?.[key]
    if (propertySchema) result[key] = validate(propertySchema, item, `${path}.${key}`)
    else if (schema.additionalProperties === false) throw invalid(`${path}.${key} is not a known field`)
    else if (isSchemaObject(schema.additionalProperties)) result[key] = validate(schema.additionalProperties, item, `${path}.${key}`)
    else result[key] = item
  }
  for (const [key, propertySchema] of Object.entries(schema.properties || {})) {
    if (result[key] === undefined && propertySchema.default !== undefined) result[key] = structuredClone(propertySchema.default)
  }
  return result
}

export function validate(schema, value, path = 'input') {
  if (schema.anyOf) {
    const reasons = []
    for (const option of schema.anyOf) {
      try {
        return validate(option, value, path)
      } catch (err) {
        reasons.push(err.message)
      }
    }
    throw invalid(`${path} does not match any accepted form (${reasons.join('; ')})`)
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type]
    if (!types.some(type => matchesType(value, type))) throw invalid(`${path} must be of type ${types.join(' or ')}`)
  }
  if (schema.enum && !schema.enum.includes(value)) throw invalid(`${path} must be one of: ${schema.enum.join(', ')}`)
  if (schema.const !== undefined && value !== schema.const) throw invalid(`${path} must be ${JSON.stringify(schema.const)}`)
  const kind = typeOf(value)
  if (kind === 'number') return validateNumber(schema, value, path)
  if (kind === 'string') return validateString(schema, value, path)
  if (kind === 'array') return validateArray(schema, value, path)
  if (kind === 'object') return validateObject(schema, value, path)
  return value
}
