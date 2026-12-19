const { randomBytes } = require('crypto')
const { command, db, ensure, getDoc, hash, identifier, inTransaction, member, requiredText } = require('./db')
const { nativeAttachmentStorage } = require('./attachment-storage')
const limits = require('./attachments.config.json')

const collection = 'task_attachment_uploads'
const uploadWindow = 15 * 60 * 1000
const retention = 24 * 60 * 60 * 1000
const writeGrace = 5 * 60 * 1000
const cleanupRetryDelay = 60 * 60 * 1000
// Base64 plus the cloud-object request envelope must stay below Alipay's 6 MB limit.
const maxTransportBytes = 4 * 1024 * 1024

function attachmentLimit(name, ceiling = Number.MAX_SAFE_INTEGER) {
  const value = limits[name]
  ensure(Number.isSafeInteger(value) && value >= 1 && value <= ceiling,
    'ATTACHMENT_CONFIG_INVALID', '附件额度配置无效，请联系维护人员')
  return value
}

function requireAttachmentCount(count) {
  const maximum = attachmentLimit('maxFilesPerSubmission')
  ensure(count <= maximum, 'ATTACHMENT_LIMIT_EXCEEDED', `每版成果最多提交 ${maximum} 个附件`,
    { maxFilesPerSubmission: maximum })
}

function fileMetadata(input) {
  const fileName = requiredText(input.fileName, '文件名', 180)
  ensure(!/[\u0000-\u001f\u007f/\\]/u.test(fileName) && !['.', '..'].includes(fileName),
    'INVALID_INPUT', '文件名不能含路径或控制字符')
  const contentType = requiredText(input.contentType, '文件类型', 128).toLowerCase()
  ensure(/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/.test(contentType),
    'INVALID_INPUT', '文件类型格式不正确')
  ensure(Number.isSafeInteger(input.bytes) && input.bytes >= 1,
    'INVALID_INPUT', '文件大小须为有效的正整数（字节）')
  return { fileName, contentType, bytes: input.bytes }
}

function attachmentView({ attachmentId, fileName, contentType, bytes }) {
  return { attachmentId, fileName, contentType, bytes }
}

function submissionAttachmentViews(submission) {
  return (submission.attachments ?? []).map(attachment => {
    const removed = submission.attachmentRemovals?.find(row => row.attachmentId === attachment.attachmentId)
    return removed ? { attachmentId: attachment.attachmentId, removedAt: removed.removedAt }
      : attachmentView(attachment)
  })
}

function availableAttachment(submission, taskId, attachmentId) {
  const attachment = submission?.taskId === taskId &&
    submission.attachments?.find(item => item.attachmentId === attachmentId)
  ensure(attachment, 'ATTACHMENT_NOT_FOUND', '找不到此版本的附件')
  ensure(!submission.attachmentRemovals?.some(row => row.attachmentId === attachmentId),
    'ATTACHMENT_REMOVED', '此附件已移除')
  return attachment
}

function requireBoundUpload(upload, task, submissionId, attachment) {
  ensure(upload?.state === 'consumed' && upload.submissionId === submissionId &&
    upload.taskId === task._id && upload.projectId === task.projectId && upload.objectKey === attachment.objectKey &&
    upload.sha256 === attachment.sha256 && upload.encryptionKey,
  'ATTACHMENT_UNAVAILABLE', '附件存储记录不一致，请联系维护人员')
}

async function readUpload(source, task, uid, uploadId) {
  const row = await getDoc(source, collection, uploadId)
  ensure(row?.taskId === task._id && row.projectId === task.projectId && row.uid === uid,
    'ATTACHMENT_NOT_FOUND', '找不到此任务的上传记录')
  return row
}

function requireLiveUpload(row, now) {
  ensure(row.expiresAt > now && ['pending', 'confirmed'].includes(row.state),
    'ATTACHMENT_UNAVAILABLE', '附件已过期、已使用或正在清理，请重新上传')
}

async function consumeUploads(transaction, task, uid, uploadIds, submissionId, now) {
  const manifest = []
  let total = 0
  for (const uploadId of uploadIds) {
    const row = await readUpload(transaction, task, uid, uploadId)
    requireLiveUpload(row, now)
    ensure(row.state === 'confirmed', 'ATTACHMENT_NOT_CONFIRMED', '附件尚未确认上传')
    total += row.bytes
    manifest.push({ ...attachmentView({ ...row, attachmentId: uploadId }),
      objectKey: row.objectKey, sha256: row.sha256 })
  }
  if (manifest.length) {
    const maximum = attachmentLimit('maxTotalBytesPerSubmission')
    ensure(total <= maximum, 'ATTACHMENT_LIMIT_EXCEEDED', `每版附件总大小最多 ${maximum} 字节`,
      { maxTotalBytesPerSubmission: maximum })
  }
  for (const uploadId of uploadIds) {
    await transaction.collection(collection).doc(uploadId).update({ state: 'consumed', submissionId, cleanupAt: null })
  }
  return manifest
}

function readContent(value) {
  ensure(typeof value === 'string' && value.length >= 4 && value.length <= Math.ceil(maxTransportBytes / 3) * 4,
    'INVALID_INPUT', '附件内容须为有效的 Base64')
  const bytes = Buffer.from(value, 'base64')
  ensure(bytes.length <= maxTransportBytes && bytes.toString('base64') === value,
    'INVALID_INPUT', '附件内容须为有效的 Base64')
  return bytes
}

function verifyContent(attachment, bytes) {
  ensure(Buffer.isBuffer(bytes) && bytes.length === attachment.bytes && hash(bytes) === attachment.sha256,
    'ATTACHMENT_UNAVAILABLE', '附件内容与登记的文件不一致')
}

function createAttachmentMethods({ taskWrite, readTask, requireSubmissionReady }, storage = nativeAttachmentStorage()) {

  return {
    async beginAttachmentUpload(uid, input) {
      const requestId = requiredText(input.requestId, '上传请求标识', 128)
      const metadata = fileMetadata(input)
      const row = await taskWrite(uid, input, async (transaction, project, task) => {
        await requireSubmissionReady(transaction, task, uid)
        const _id = identifier(task._id, uid, requestId)
        const existing = await getDoc(transaction, collection, _id)
        const now = Date.now()
        if (existing) {
          ensure(Object.keys(metadata).every(key => existing[key] === metadata[key]),
            'REQUEST_CONFLICT', '上传请求标识已用于其他文件')
          requireLiveUpload(existing, now)
          ensure(existing.state === 'confirmed' || existing.uploadUntil > now,
            'ATTACHMENT_UNAVAILABLE', '本次上传已经超时')
          return existing
        }
        const maximum = attachmentLimit('maxFileBytes', maxTransportBytes)
        ensure(metadata.bytes <= maximum, 'ATTACHMENT_LIMIT_EXCEEDED', `单件附件最多 ${maximum} 字节`,
          { maxFileBytes: maximum })
        const key = randomBytes(16).toString('hex')
        const record = { _id, projectId: task.projectId, taskId: task._id, uid, ...metadata,
          objectKey: storage.allocate(key), encryptionKey: randomBytes(32).toString('hex'),
          state: 'pending', uploadUntil: now + uploadWindow, expiresAt: now + retention, cleanupAt: now + retention }
        await transaction.collection(collection).add(record)
        return record
      })
      return { uploadId: row._id, uploadUntil: row.uploadUntil, expiresAt: row.expiresAt, confirmed: row.state === 'confirmed' }
    },

    async uploadAttachment(uid, input) {
      const uploadId = requiredText(input.uploadId, '上传 ID', 128)
      const bytes = readContent(input.contentBase64)
      const sha256 = hash(bytes)
      const row = await taskWrite(uid, input, async (transaction, project, task) => {
        await requireSubmissionReady(transaction, task, uid)
        const upload = await readUpload(transaction, task, uid, uploadId)
        const now = Date.now()
        requireLiveUpload(upload, now)
        ensure(bytes.length === upload.bytes, 'INVALID_INPUT', '文件大小与上传登记不符')
        ensure(!upload.sha256 || upload.sha256 === sha256,
          'REQUEST_CONFLICT', '此上传记录已用于另一份文件，请重新登记')
        if (upload.state === 'confirmed') return upload
        ensure(upload.uploadUntil > now, 'ATTACHMENT_UNAVAILABLE', '本次上传已经超时')
        if (!upload.sha256) await transaction.collection(collection).doc(uploadId).update({ sha256 })
        return { ...upload, sha256 }
      })
      if (row.state === 'pending') {
        // The persisted digest means an interrupted or concurrent retry can only write the same bytes.
        await storage.write(row.objectKey, bytes, row.encryptionKey)
        verifyContent(row, await storage.read(row.objectKey, row.encryptionKey))
        await taskWrite(uid, input, async (transaction, project, task) => {
          await requireSubmissionReady(transaction, task, uid)
          const current = await readUpload(transaction, task, uid, uploadId)
          requireLiveUpload(current, Date.now())
          if (current.state === 'pending') {
            await transaction.collection(collection).doc(uploadId).update({ state: 'confirmed' })
          }
        })
      }
      return { ...attachmentView({ ...row, attachmentId: uploadId }), expiresAt: row.expiresAt }
    },

    async downloadAttachment(uid, input) {
      const task = await readTask(db, requiredText(input.taskId, '任务 ID', 128))
      const actor = await member(db, task.projectId, uid)
      ensure(task.status !== 'draft' || ['owner', 'admin'].includes(actor.role), 'FORBIDDEN', '没有此任务的查看权限')
      const submissionId = requiredText(input.submissionId, '成果版本 ID', 128)
      const attachmentId = requiredText(input.attachmentId, '附件 ID', 128)
      const submission = await getDoc(db, 'task_submissions', submissionId)
      const attachment = availableAttachment(submission, task._id, attachmentId)
      const upload = await getDoc(db, collection, attachmentId)
      requireBoundUpload(upload, task, submissionId, attachment)
      const bytes = await storage.read(attachment.objectKey, upload.encryptionKey)
      verifyContent(attachment, bytes)
      await member(db, task.projectId, uid)
      await readTask(db, task._id)
      availableAttachment(await getDoc(db, 'task_submissions', submissionId), task._id, attachmentId)
      return { ...attachmentView(attachment), contentBase64: bytes.toString('base64') }
    },

    async removeSubmissionAttachment(uid, input) {
      const submissionId = requiredText(input.submissionId, '成果版本 ID', 128)
      const attachmentId = requiredText(input.attachmentId, '附件 ID', 128)
      const reason = requiredText(input.reason, '移除原因', 500)
      return taskWrite(uid, input, async (transaction, project, task, actor) => {
        ensure(actor.role === 'owner', 'FORBIDDEN', '只有项目组长可以移除已提交附件')
        const submission = await getDoc(transaction, 'task_submissions', submissionId)
        const removals = submission?.attachmentRemovals ?? []
        const existing = submission?.taskId === task._id && removals.find(row => row.attachmentId === attachmentId)
        if (existing) return { attachmentId, removedAt: existing.removedAt }
        const attachment = availableAttachment(submission, task._id, attachmentId)
        const upload = await getDoc(transaction, collection, attachmentId)
        requireBoundUpload(upload, task, submissionId, attachment)
        const removedAt = Date.now()
        await transaction.collection('task_submissions').doc(submissionId).update({
          attachmentRemovals: [...removals, { attachmentId, removedAt, removedBy: uid, reason }]
        })
        const cleanupAt = Math.max(removedAt, upload.uploadUntil + writeGrace)
        await transaction.collection(collection).doc(attachmentId).update({
          state: 'cleaning', cleanupAt, encryptionKey: null
        })
        return { attachmentId, removedAt }
      })
    }
  }
}

async function cleanupUpload(uploadId, storage = nativeAttachmentStorage(), now = Date.now()) {
  const row = await inTransaction(async transaction => {
    const current = await getDoc(transaction, collection, uploadId)
    if (!current || current.purgeJobId || ['cleaned', 'consumed'].includes(current.state) || current.uploadUntil + writeGrace > now) return null
    if (current.state === 'cleaning') {
      if (current.submissionId) {
        const submission = await getDoc(transaction, 'task_submissions', current.submissionId)
        ensure(submission?.taskId === current.taskId &&
          submission.attachmentRemovals?.some(item => item.attachmentId === uploadId) &&
          submission.attachments?.some(item => item.attachmentId === uploadId &&
            item.objectKey === current.objectKey && item.sha256 === current.sha256),
        'ATTACHMENT_UNAVAILABLE', '找不到对应的附件移除记录')
      }
      return current
    }
    if (current.expiresAt > now || !['pending', 'confirmed'].includes(current.state)) return null
    await transaction.collection(collection).doc(uploadId).update({ state: 'cleaning', encryptionKey: null })
    return { ...current, state: 'cleaning' }
  })
  if (!row) return false

  // A failed or uncertain deletion leaves the durable record available for retry.
  await storage.reclaim(row.objectKey)
  await inTransaction(async transaction => {
    const current = await getDoc(transaction, collection, uploadId)
    if (current?.state !== row.state || current.purgeJobId) return
    await transaction.collection(collection).doc(uploadId).update({ state: 'cleaned', cleanedAt: Date.now(), cleanupAt: null })
  })
  return true
}

async function cleanupAttachments(storage = nativeAttachmentStorage(), now = Date.now()) {
  const { data } = await db.collection(collection)
    .where({ state: command.in(['pending', 'confirmed', 'cleaning']), cleanupAt: command.lte(now) })
    .orderBy('cleanupAt', 'asc').orderBy('_id', 'asc').limit(20).get()
  let cleaned = 0
  let failed = 0
  for (const row of data) {
    try {
      if (await cleanupUpload(row._id, storage, now)) cleaned++
    } catch (error) {
      failed++
      console.error('YanXu attachment cleanup failed', row._id, error.errCode || error.code || error.name)
      await inTransaction(async transaction => {
        const current = await getDoc(transaction, collection, row._id)
        if (current?.cleanupAt != null && current.cleanupAt <= now &&
            ['pending', 'confirmed', 'cleaning'].includes(current.state)) {
          await transaction.collection(collection).doc(row._id).update({ cleanupAt: Date.now() + cleanupRetryDelay })
        }
      })
    }
  }
  return { checked: data.length, cleaned, failed }
}

module.exports = { cleanupAttachments, cleanupUpload, consumeUploads, createAttachmentMethods,
  requireAttachmentCount, submissionAttachmentViews }
