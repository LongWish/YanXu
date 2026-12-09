# 研序联调云空间

在 HBuilderX 中关联同一个研序支付宝云空间。官方云对象位于 `uni_modules/uni-id-pages/uniCloud/cloudfunctions/uni-id-co`，Schema 位于同模块的 `uniCloud/database`。先确认目标空间中已有的 uni-id 配置与集合，再部署需要的模块和 Schema。

本地将 `uni-id/config.example.json` 复制为同目录的 `config.json`，使用联调空间的实际配置。全新测试空间可使用独立随机密钥。已有账号的空间沿用原密码密钥和 Token 配置。两个端使用同一应用身份，联调账号可通过登录页的「注册账号」创建。本工程沿用根目录 `manifest.json` 的团队 AppID。

自助注册复用 `uni-id-co.registerUser`、`createCaptcha` 和 `refreshCaptcha`。联调前确认云端已有 `uni-id-users`、`opendb-verify-codes` 及官方账号依赖集合，`uni-id` 配置允许不带账号邀请码注册。注册后使用项目邀请码加入项目。
