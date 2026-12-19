const { createHash } = require('crypto')

const db = uniCloud.database()
const command = db.command
const restoreWindow = 30 * 24 * 60 * 60 * 1000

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

function idList(value, field) {
  ensure(Array.isArray(value), 'INVALID_INPUT', field + '需为 ID 列表')
  const ids = value.map(id => requiredText(id, field + ' ID', 128))
  ensure(new Set(ids).size === ids.length, 'INVALID_INPUT', field + '不能重复')
  return ids
}

function timestamp(value, field = '截止时间') {
  ensure(Number.isSafeInteger(value) && value > 0 && value <= 8640000000000000,
    'INVALID_INPUT', field + '需为毫秒时间戳')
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

function isActiveMember(row) {
  return Boolean(row && (row.status === undefined || row.status === 'active'))
}

function activeMemberStatus() {
  return command.or(command.eq('active'), command.exists(false))
}

function activeRecord() {
  return command.or(command.exists(false), command.eq(null))
}

function requireActiveProject(project) {
  ensure(project, 'NOT_FOUND', '项目不存在')
  ensure(!project.deletedAt, 'PROJECT_DELETED', '项目已删除')
}

async function member(source, projectId, uid, roles) {
  const row = await getDoc(source, 'project_members', identifier(projectId, uid))
  ensure(isActiveMember(row) && (!roles || roles.includes(row.role)), 'FORBIDDEN', '没有此项目的操作权限')
  if (source === db) requireActiveProject(await getDoc(source, 'projects', projectId))
  return row
}

async function inTransaction(operation) {
  for (let attempt = 1; ; attempt++) {
    const transaction = await db.startTransaction()
    try {
      const value = await operation(transaction)
      await transaction.commit()
      return value
    } catch (error) {
      try { await transaction.rollback() } catch (_) { /* Preserve the original failure. */ }
      const conflict = [error.code, error.errCode].some(code => String(code) === '112') ||
        [error.code, error.errCode, error.message, error.errMsg]
          .some(value => /\bWriteConflict\b/i.test(String(value)))
      if (!conflict) throw error
      ensure(attempt < 3, 'WRITE_CONFLICT', '有其他成员正在更新项目，请稍后重试')
      await new Promise(resolve => setTimeout(resolve, attempt * 30))
    }
  }
}

// All project writes share one transactional revision, including task and role changes.
async function projectWrite(projectId, operation, { includeDeleted = false } = {}) {
  return inTransaction(async transaction => {
    const project = await getDoc(transaction, 'projects', projectId)
    if (includeDeleted) ensure(project, 'NOT_FOUND', '项目不存在')
    else requireActiveProject(project)
    const revision = project.revision + 1
    await transaction.collection('projects').doc(projectId).update({ revision })
    return operation(transaction, { ...project, revision })
  })
}

module.exports = {
  BusinessError, activeMemberStatus, activeRecord, all, command, db, ensure, getDoc, hash, identifier, idList,
  inTransaction, isActiveMember, member, page, projectWrite, requireActiveProject, requiredText, restoreWindow, timestamp
}
