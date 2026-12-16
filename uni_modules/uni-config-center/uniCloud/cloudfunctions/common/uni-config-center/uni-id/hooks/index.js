module.exports = {
  beforeRegister ({ userRecord }) {
    // postRegister sets register_env, including for public registerAdmin. Authenticated addUser bypasses it.
    if (userRecord.register_env && userRecord.role?.includes('admin')) {
      throw { errCode: 'uni-id-permission-error' }
    }
    return userRecord
  }
}
