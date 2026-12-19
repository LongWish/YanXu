const { createCipheriv, createDecipheriv, randomBytes } = require('crypto')
const { ensure } = require('./db')

const directory = 'yanxu-attachments'
const envelopeVersion = 1
const headerBytes = 29

function keyBytes(key) {
  ensure(typeof key === 'string' && /^[a-f0-9]{64}$/.test(key),
    'ATTACHMENT_UNAVAILABLE', '附件缺少有效的加密密钥')
  return Buffer.from(key, 'hex')
}

function encrypt(fileID, bytes, key) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', keyBytes(key), nonce)
  cipher.setAAD(Buffer.from(fileID))
  const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()])
  return Buffer.concat([Buffer.from([envelopeVersion]), nonce, cipher.getAuthTag(), encrypted])
}

function decrypt(fileID, bytes, key) {
  ensure(Buffer.isBuffer(bytes) && bytes.length > headerBytes && bytes[0] === envelopeVersion,
    'ATTACHMENT_UNAVAILABLE', '附件内容无法校验')
  const decipher = createDecipheriv('aes-256-gcm', keyBytes(key), bytes.subarray(1, 13))
  decipher.setAAD(Buffer.from(fileID))
  decipher.setAuthTag(bytes.subarray(13, headerBytes))
  try {
    return Buffer.concat([decipher.update(bytes.subarray(headerBytes)), decipher.final()])
  } catch (_) {
    ensure(false, 'ATTACHMENT_UNAVAILABLE', '附件内容无法校验')
  }
}

function prefix() {
  const info = uniCloud.getCloudInfos?.()?.[0]
  ensure(info?.provider === 'alipay' && /^[a-z0-9-]+$/.test(info.spaceId),
    'ATTACHMENT_STORAGE_UNAVAILABLE', '附件需要关联已配置私有目录的 DCloud 支付宝云空间')
  return `cloud://${info.spaceId}/${directory}/`
}

function cloudPath(fileID) {
  const base = prefix()
  ensure(typeof fileID === 'string' && fileID.startsWith(base) && /^[a-f0-9]{32}\.bin$/.test(fileID.slice(base.length)),
    'ATTACHMENT_UNAVAILABLE', '附件缺少有效的存储地址')
  return `${directory}/${fileID.slice(base.length)}`
}

function nativeAttachmentStorage() {
  return {
    allocate(key) {
      return prefix() + key + '.bin'
    },

    async write(fileID, bytes, key) {
      const result = await uniCloud.uploadFile({ cloudPath: cloudPath(fileID), fileContent: encrypt(fileID, bytes, key) })
      ensure(result?.fileID === fileID, 'ATTACHMENT_STORAGE_UNAVAILABLE', '云存储返回的附件地址与登记地址不一致')
    },

    async read(fileID, key) {
      cloudPath(fileID)
      const result = await uniCloud.downloadFile({ fileID })
      return decrypt(fileID, result?.fileContent, key)
    },

    async reclaim(fileID) {
      cloudPath(fileID)
      await uniCloud.deleteFile({ fileList: [fileID] })
      const result = await uniCloud.getTempFileURL({ fileList: [fileID] })
      const file = result?.fileList?.[0]
      ensure(file?.status === -1 && !file.tempFileURL,
        'ATTACHMENT_UNAVAILABLE', '云存储尚未确认附件已清理')
    }
  }
}

module.exports = { nativeAttachmentStorage }
