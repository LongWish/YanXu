const { createHash } = require('crypto')

const db = uniCloud.database()
const command = db.command

class BusinessError extends Error {
  constructor(code, message, data) {
    super(message)
    this.code = code
    this.data = data
  }
}

function ensure(condition, code, message, data) {
  if (!condition) throw new BusinessError(code, message, data)
}

function requiredText(value, field, maxLength) {
  ensure(typeof value === 'string' && value.trim().length > 0 &&
    value.trim().length <= maxLength, 'INVALID_INPUT', field + '格式不正确')
  return value.trim()
}

function timestamp(value) {
  ensure(Number.isSafeInteger(value) && value > 0 && value <= 8640000000000000,
    'INVALID_INPUT', '截止时间需为毫秒时间戳')
  return value
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex')
}

function identifier(...values) {
  return hash(JSON.stringify(values)).slice(0, 32)
}

async function getDoc(source, collection, id) {
  const { data } = await source.collection(collection).doc(id).get()
  return (Array.isArray(data) ? data[0] : data) || null
}

async function page(collection, filter, input = {}, order = []) {
  const { offset = 0, limit = 50 } = input
  ensure(Number.isSafeInteger(offset) && offset >= 0 &&
    Number.isSafeInteger(limit) && limit >= 1 && limit <= 100,
    'INVALID_INPUT', '分页参数不正确')
  let query = db.collection(collection).where(filter)
  for (const [field, direction] of order) query = query.orderBy(field, direction)
  const { data } = await query.orderBy('_id', 'asc').skip(offset).limit(limit + 1).get()
  return { items: data.slice(0, limit), nextOffset: data.length > limit ? offset + limit : null }
}

async function all(collection, filter) {
  const records = []
  let offset = 0
  do {
    const result = await page(collection, filter, { offset, limit: 100 })
    records.push(...result.items)
    offset = result.nextOffset
  } while (offset !== null)
  return records
}

async function member(source, projectId, uid, roles) {
  const row = await getDoc(source, 'project_members', identifier(projectId, uid))
  ensure(row && (!roles || roles.includes(row.role)), 'FORBIDDEN', '没有此项目的操作权限')
  return row
}

// All project writes share one transactional revision, including task and role changes.
async function projectWrite(projectId, operation) {
  const result = await db.runTransaction(async transaction => {
    const project = await getDoc(transaction, 'projects', projectId)
    ensure(project, 'NOT_FOUND', '项目不存在')
    const revision = project.revision + 1
    await transaction.collection('projects').doc(projectId).update({ revision })
    return { value: await operation(transaction, { ...project, revision }) }
  })
  return result.value
}

module.exports = {
  BusinessError, all, command, db, ensure, getDoc, hash, identifier,
  member, page, projectWrite, requiredText, timestamp
}
