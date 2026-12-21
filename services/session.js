import routes from '@/pages.json'

export const workbenchUrl = '/' + routes.pages[0].path
export const loginUrl = '/' + routes.uniIdRouter.loginPage

export function currentSessionUid() {
  const { uid, tokenExpired } = uniCloud.getCurrentUserInfo() || {}
  return tokenExpired > Date.now() ? uid || '' : ''
}

export function isSessionError(error) {
  return ['AUTH_REQUIRED', 'uni-id-token-expired', 'uni-id-check-token-failed', 'uni-id-token-not-exist']
    .includes(error?.code)
}
